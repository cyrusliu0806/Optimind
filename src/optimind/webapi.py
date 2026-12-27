"""Standalone Optimization Studio API.

Run: uvicorn optimind.webapi:app --port 8031
Stateless solving service with hard resource limits:
streaming request body cap (closes Transfer-Encoding: chunked bypass),
per-type instance caps, wall-budget cap, concurrency cap,
oracle worst-case caps, closed CORS default, no stack traces to clients.
"""

from __future__ import annotations

import logging
import math
import os
import threading
from typing import Any

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .agent import AdaptiveAgent, FixedPortfolioAgent, FixedSingleAgent, algorithm_candidates
from .agent_loop import run_agent_task
from .arena import run_arena
from .base import Budget, VerifyReport, digest_problem
from .llm import BudgetExhausted, LLMProvider, ProviderError, TokenBudget, load_llm_config
from .problems import detect_problem_type, get_problem_class, run_oracle, run_verifier

app = FastAPI(title="Optimind — Verified Optimization Studio API", version="1.0.0")

# ---- limits (configurable via env; all enforced with tests) ----


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


class Limits:
    BODY_BYTES = _env_int("OPTIMIND_BODY_BYTES", 1_048_576)  # 1 MiB
    MAX_WALL_SECONDS = _env_int("OPTIMIND_MAX_WALL_SECONDS", 300)
    MAX_CONCURRENCY = _env_int("OPTIMIND_MAX_CONCURRENCY", 2)
    KNAPSACK_ITEMS = _env_int("OPTIMIND_KNAPSACK_ITEMS", 2000)
    ASSIGNMENT_N = _env_int("OPTIMIND_ASSIGNMENT_N", 100)
    JOBSHOP_OPS = _env_int("OPTIMIND_JOBSHOP_OPS", 300)
    JOBSHOP_MACHINES = _env_int("OPTIMIND_JOBSHOP_MACHINES", 20)
    COEFF_MAX = 1_000_000_000
    DURATION_MAX = 10_000_000


class _BodyTooLarge(Exception):
    pass


class _StreamingBodyLimitMiddleware:
    """True ASGI streaming byte cap — rejects chunked requests past BODY_BYTES with 413."""

    def __init__(self, asgi_app, max_bytes: int):
        self.asgi_app = asgi_app
        self.max_bytes = max_bytes

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            await self.asgi_app(scope, receive, send)
            return
        headers = {k.lower(): v for k, v in (scope.get("headers") or [])}
        cl = headers.get(b"content-length")
        if cl and cl.isdigit() and int(cl) > self.max_bytes:
            resp = JSONResponse({"ok": False, "error": "request body too large"}, status_code=413)
            await resp(scope, receive, send)
            return
        if scope.get("method") not in ("POST", "PUT", "PATCH"):
            await self.asgi_app(scope, receive, send)
            return
        received = 0
        chunks: list[bytes] = []
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            received += len(chunk)
            if received > self.max_bytes:
                resp = JSONResponse({"ok": False, "error": "request body too large"}, status_code=413)
                await resp(scope, receive, send)
                return
            chunks.append(chunk)
            if not message.get("more_body", False):
                break
        full_body = b"".join(chunks)
        sent = False

        async def replay_receive():
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": full_body, "more_body": False}
            return {"type": "http.disconnect"}

        await self.asgi_app(scope, replay_receive, send)


app.add_middleware(_StreamingBodyLimitMiddleware, max_bytes=Limits.BODY_BYTES)


# ---- concurrency cap ----
_solve_semaphore = threading.BoundedSemaphore(Limits.MAX_CONCURRENCY)
# 审计 Medium 修复：agent 任务的 LLM I/O（可达数十秒）使用独立信号量，
# 不再占满求解端点的并发槽（此前两个 agent 任务会饿死 /solve）。
# Audit Medium fix: agent tasks get a dedicated semaphore — long LLM I/O no
# longer starves the solver endpoints.
_agent_semaphore = threading.BoundedSemaphore(1)


def _with_semaphore(fn, *args, **kwargs):
    acquired = _solve_semaphore.acquire(timeout=0.5)
    if not acquired:
        return JSONResponse(
            {"ok": False, "error": "server busy: concurrency cap reached", "limit": Limits.MAX_CONCURRENCY},
            status_code=429,
        )
    try:
        return fn(*args, **kwargs)
    finally:
        _solve_semaphore.release()


def _with_agent_semaphore(fn, *args, **kwargs):
    acquired = _agent_semaphore.acquire(timeout=0.5)
    if not acquired:
        return JSONResponse(
            {"ok": False, "error": "server busy: another agent task is running", "limit": 1},
            status_code=429,
        )
    try:
        return fn(*args, **kwargs)
    finally:
        _agent_semaphore.release()


# ---- CORS: closed default; production MUST set OPTIMIND_ALLOWED_ORIGINS ----
_origins = os.environ.get(
    "OPTIMIND_ALLOWED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173",
).split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in _origins],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def _catch_all(request: Request, exc: Exception):
    # no stack traces / paths to clients; details stay in server logs
    logging.getLogger("uvicorn.error").exception("internal error on %s", request.url.path)
    return JSONResponse({"ok": False, "error": "internal error"}, status_code=500)


def _json_safe(value: Any) -> Any:
    """Replace non-finite floats (inf bounds) with None so JSON stays valid."""
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if isinstance(value, dict):
        return {k: _json_safe(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_json_safe(v) for v in value]
    return value


class BudgetIn(BaseModel):
    max_wall_seconds: float = Field(default=10.0, gt=0, le=Limits.MAX_WALL_SECONDS)
    max_deterministic_units: float | None = Field(default=None, gt=0)


class SolveIn(BaseModel):
    problem: dict[str, Any]
    budget: BudgetIn = BudgetIn()
    strategy: str = Field(default="adaptive", pattern="^(fixed-single|fixed-portfolio|adaptive)$")


class ArenaIn(BaseModel):
    problem: dict[str, Any]
    budget: BudgetIn = BudgetIn()
    mode: str = Field(default="benchmark", pattern="^(portfolio|benchmark)$")
    algorithms: list[str] = Field(default_factory=list, max_length=8)


# ---- instance caps + coefficient guards (V2.1 P-4) ----


def _check_instance_caps(payload: dict[str, Any]) -> str | None:
    try:
        keys = set(payload)
        if {"items", "capacity"} <= keys:
            if len(payload["items"]) > Limits.KNAPSACK_ITEMS:
                return f"knapsack items exceed cap {Limits.KNAPSACK_ITEMS}"
            for it in payload["items"]:
                if it["weight"] > Limits.COEFF_MAX or it["value"] > Limits.COEFF_MAX:
                    return "knapsack coefficient exceeds cap"
        if {"agent_ids", "task_ids", "costs"} <= keys:
            na, nt = len(payload["agent_ids"]), len(payload["task_ids"])
            if max(na, nt) > Limits.ASSIGNMENT_N:
                return f"assignment size {max(na, nt)} exceeds cap {Limits.ASSIGNMENT_N}"
            for row in payload["costs"]:
                for c in row:
                    if abs(c) > Limits.COEFF_MAX:
                        return "assignment cost exceeds cap"
        if {"machines", "jobs"} <= keys:
            n_ops = sum(len(j["operations"]) for j in payload["jobs"])
            if n_ops > Limits.JOBSHOP_OPS:
                return f"jobshop ops {n_ops} exceed cap {Limits.JOBSHOP_OPS}"
            if len(payload["machines"]) > Limits.JOBSHOP_MACHINES:
                return f"jobshop machines exceed cap {Limits.JOBSHOP_MACHINES}"
            for j in payload["jobs"]:
                for op in j["operations"]:
                    if op["duration"] > Limits.DURATION_MAX:
                        return "jobshop duration exceeds cap"
        return None
    except (KeyError, TypeError, AttributeError):
        return "invalid instance structure"


EXAMPLES: dict[str, dict[str, Any]] = {
    "knapsack": {
        "items": [
            {"id": "gpu-hour", "weight": 12, "value": 48},
            {"id": "cryostat", "weight": 7, "value": 30},
            {"id": "mass-spec", "weight": 5, "value": 22},
            {"id": "cleanroom", "weight": 9, "value": 35},
            {"id": "microscope", "weight": 4, "value": 16},
            {"id": "wind-tunnel", "weight": 15, "value": 52},
            {"id": "sequencer", "weight": 3, "value": 13},
            {"id": "centrifuge", "weight": 6, "value": 24},
        ],
        "capacity": 25,
    },
    "assignment": {
        "agent_ids": ["team-alpha", "team-beta", "team-gamma", "team-delta"],
        "task_ids": ["t-clean", "t-annotate", "t-train", "t-eval"],
        "costs": [
            [4, 6, 9, 7],
            [5, 3, 8, 6],
            [7, 5, 4, 8],
            [6, 8, 5, 3],
        ],
        "allowed": [
            [True, True, True, True],
            [True, True, True, True],
            [True, False, True, True],
            [True, True, True, True],
        ],
        "agent_capacity": 1,
    },
    "jobshop": {
        "machines": ["m1", "m2"],
        "jobs": [
            {"id": "j1", "operations": [{"id": "o1", "machine": "m1", "duration": 3}, {"id": "o2", "machine": "m2", "duration": 2}]},
            {"id": "j2", "operations": [{"id": "o3", "machine": "m2", "duration": 4}, {"id": "o4", "machine": "m1", "duration": 1}]},
        ],
    },
}


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok", "engine": "optimind", "version": app.version,
        "limits": {
            "body_bytes": Limits.BODY_BYTES,
            "max_wall_seconds": Limits.MAX_WALL_SECONDS,
            "max_concurrency": Limits.MAX_CONCURRENCY,
            "knapsack_items": Limits.KNAPSACK_ITEMS,
            "assignment_n": Limits.ASSIGNMENT_N,
            "jobshop_ops": Limits.JOBSHOP_OPS,
        },
    }


@app.get("/api/examples")
def examples() -> dict[str, Any]:
    return EXAMPLES


@app.post("/api/solve")
def solve(body: SolveIn):
    return _with_semaphore(_solve_impl, body)


def _solve_impl(body: SolveIn):
    payload = body.problem
    try:
        ptype = detect_problem_type(payload)
    except ValueError as e:
        return {"ok": False, "error": f"unrecognized problem schema: {e}"}
    cap_err = _check_instance_caps(payload)
    if cap_err:
        return {"ok": False, "error": cap_err}
    try:
        get_problem_class(ptype)(**payload)
    except Exception as e:  # schema validation error — safe to echo (no secrets)
        return {"ok": False, "error": f"invalid instance: {e}"}
    budget = Budget(
        max_wall_seconds=body.budget.max_wall_seconds,
        max_deterministic_units=body.budget.max_deterministic_units,
    )
    agent = {
        "fixed-single": FixedSingleAgent(budget=budget),
        "fixed-portfolio": FixedPortfolioAgent(budget=budget),
        "adaptive": AdaptiveAgent(budget=budget),
    }[body.strategy]
    report = agent.run(payload)
    report["ok"] = True
    return _json_safe(report)


@app.post("/api/arena")
def arena(body: ArenaIn):
    return _with_semaphore(_arena_impl, body)


def _arena_impl(body: ArenaIn):
    payload = body.problem
    try:
        ptype = detect_problem_type(payload)
    except ValueError as e:
        return {"ok": False, "error": f"unrecognized problem schema: {e}"}
    cap_err = _check_instance_caps(payload)
    if cap_err:
        return {"ok": False, "error": cap_err}
    try:
        problem_obj = get_problem_class(ptype)(**payload)
    except Exception as e:
        return {"ok": False, "error": f"invalid instance: {e}"}
    all_cands = algorithm_candidates(ptype)
    if body.algorithms:
        wanted = set(body.algorithms)
        cands = [(n, f) for n, f in all_cands if n in wanted]
        if not cands:
            return {"ok": False, "error": f"unknown algorithms; available: {[n for n, _ in all_cands]}"}
    else:
        cands = all_cands
    sense = "max" if ptype == "knapsack" else "min"
    budget = Budget(
        max_wall_seconds=body.budget.max_wall_seconds,
        max_deterministic_units=body.budget.max_deterministic_units,
    )
    report = run_arena(
        ptype, problem_obj, lambda p, s: run_verifier(ptype, payload, s),
        cands, budget, sense=sense, mode=body.mode,
    )
    out = report.to_dict()
    out["ok"] = True
    return _json_safe(out)


class VerifyIn(BaseModel):
    problem: dict[str, Any]
    solution: dict[str, Any]


@app.post("/api/verify")
def verify(body: VerifyIn):
    """Independent verification of an externally supplied solution."""
    try:
        ptype = detect_problem_type(body.problem)
    except ValueError as e:
        return {"ok": False, "error": f"unrecognized problem schema: {e}"}
    cap_err = _check_instance_caps(body.problem)
    if cap_err:
        return {"ok": False, "error": cap_err}
    try:
        get_problem_class(ptype)(**body.problem)
    except Exception as e:
        return {"ok": False, "error": f"invalid instance: {e}"}
    try:
        rep: VerifyReport = run_verifier(ptype, body.problem, body.solution)
        return {
            "ok": True,
            "problem_type": ptype,
            "problem_digest": digest_problem(body.problem),
            "feasible": rep.ok,
            "violations": list(rep.violations),
            "verifier": "independent recomputation (no solver state)",
        }
    except Exception as e:
        return {"ok": False, "error": f"verification failed: {type(e).__name__}"}


class AgentTaskIn(BaseModel):
    text: str = Field(default="", max_length=8000)
    payload: dict[str, Any] | None = None     # 结构化实例（Deterministic Mode 必需）
    type_hint: str | None = Field(default=None, pattern="^(knapsack|assignment|jobshop)$")
    solve_wall_seconds: float = Field(default=5.0, gt=0, le=60)
    llm_max_calls: int = Field(default=6, ge=1, le=20)
    llm_max_tokens: int = Field(default=60000, ge=100, le=200_000)


@app.get("/api/agent/status")
def agent_status() -> dict[str, Any]:
    """Provider 状态（绝不返回 key 本体）。/ Provider status, never the key."""
    cfg = load_llm_config(os.environ.get("OPTIMIND_LLM_CONFIG", ""))
    if cfg is None:
        return {"provider_configured": False, "mode": "deterministic",
                "note": "set OPTIMIND_LLM_CONFIG to a JSON config file to enable LLM modeling"}
    return {"provider_configured": True, "mode": "llm+deterministic", **cfg.redacted()}


@app.post("/api/agent/task")
def agent_task(body: AgentTaskIn):
    """完整智能体闭环：NL→建模→校验→求解→独立验证。LLM 失败不影响确定性链路。"""
    return _with_agent_semaphore(_agent_task_impl, body)


def _agent_task_impl(body: AgentTaskIn):
    # 审计 High 修复：agent 路径与其他求解端点一致执行实例帽检查
    # （LLM 建模产物同样过帽，防止幻觉大数打进 CP-SAT）。
    # Audit High fix: enforce the same instance caps as every other endpoint —
    # applies to client payloads AND LLM-derived instances.
    if body.payload is not None:
        cap_err = _check_instance_caps(body.payload)
        if cap_err:
            return {"ok": False, "error": cap_err}
    cfg = load_llm_config(os.environ.get("OPTIMIND_LLM_CONFIG", ""))
    provider = LLMProvider(cfg, TokenBudget(max_calls=body.llm_max_calls, max_total_tokens=body.llm_max_tokens)) if cfg else None
    try:
        result = run_agent_task(
            body.text, provider, type_hint=body.type_hint, payload=body.payload,
            solve_wall_seconds=body.solve_wall_seconds,
            llm_max_calls=body.llm_max_calls, llm_max_tokens=body.llm_max_tokens,
        )
    except BudgetExhausted as e:
        return {"ok": False, "error": "llm_budget_exhausted", "detail": str(e)}
    except ProviderError as e:
        return {"ok": False, "error": "provider_error", "detail": str(e)[:300]}
    except Exception as e:
        # 审计 High 修复：求解器/建模的意外异常结构化为 200 错误，不泄漏堆栈
        # Audit High fix: unexpected solver/model exceptions become structured errors, no stack traces.
        return {"ok": False, "error": "agent_task_failed", "detail": type(e).__name__}
    out = result.to_dict()
    out["ok"] = result.ok
    return _json_safe(out)


@app.post("/api/oracle")
def oracle(body: SolveIn):
    """Exact brute-force reference for small instances (independent of CP-SAT).

    Worst-case iteration bounds (guaranteed termination):
    knapsack <= 2^18, assignment <= 8!, jobshop <= product of machine perms (<=4 each).
    """
    try:
        ptype = detect_problem_type(body.problem)
        ref = run_oracle(ptype, body.problem)
        bounds = {"knapsack": "2^18 enumerations", "assignment": "8! permutations", "jobshop": "machine perms (<=4 ops/machine)"}
        return {"ok": True, "problem_type": ptype, "oracle": _json_safe(ref), "worst_case": bounds[ptype]}
    except ValueError as e:
        return {"ok": False, "error": str(e)}
