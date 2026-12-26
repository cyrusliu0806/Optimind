"""Autonomous optimization closed loop (directive P0-3/P0-5).

链路 / Chain: NL → (LLM) semantic understanding & math modeling → schema
validation → deterministic solve (AdaptiveAgent) → independent verification →
auditable evidence. LLM 提案，数学与验证器裁决 — the LLM proposes, mathematics
and the independent verifier decide (P0-7). No LLM ever certifies a solution.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any

from .agent import AdaptiveAgent, extract_features
from .base import Budget, SolveStatus, digest_problem
from .llm import LLMProvider, TokenBudget, model_from_nl
from .problems import detect_problem_type, run_verifier


@dataclass
class AgentTaskResult:
    ok: bool
    mode: str                                  # "llm+deterministic" | "deterministic"
    stages: list[dict[str, Any]] = field(default_factory=list)
    problem_type: str | None = None
    problem_digest: str | None = None
    best: dict[str, Any] | None = None
    verified: bool | None = None
    verification_violations: list[str] = field(default_factory=list)
    stop_reason: str | None = None
    llm_usage: dict[str, int] = field(default_factory=dict)
    total_seconds: float = 0.0
    failure: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "ok": self.ok, "mode": self.mode, "stages": self.stages,
            "problem_type": self.problem_type, "problem_digest": self.problem_digest,
            "best": self.best, "verified": self.verified,
            "verification_violations": self.verification_violations,
            "stop_reason": self.stop_reason, "llm_usage": self.llm_usage,
            "total_seconds": round(self.total_seconds, 3), "failure": self.failure,
        }


def run_agent_task(
    text: str,
    provider: LLMProvider | None,
    *,
    type_hint: str | None = None,
    payload: dict[str, Any] | None = None,   # 直接给结构化实例时跳过 LLM 建模 / structured input skips modeling
    solve_wall_seconds: float = 5.0,
    llm_max_calls: int = 6,
    llm_max_tokens: int = 60_000,
) -> AgentTaskResult:
    """完整闭环；provider=None 时进入 Deterministic Mode（跳过建模，要求结构化 payload）。"""
    t0 = time.monotonic()
    out = AgentTaskResult(ok=False, mode="llm+deterministic" if provider else "deterministic")
    # 预算单一来源 = provider.budget（请求帽写入其上）；单一账本防漂移。
    # Single budget source of truth = provider.budget; request caps are written onto it.
    if provider is not None:
        provider.budget = TokenBudget(max_calls=llm_max_calls, max_total_tokens=llm_max_tokens)

    # ---- stage 1: understanding & modeling ----
    if payload is None:
        if provider is None:
            out.failure = "deterministic mode requires a structured payload (no LLM configured)"
            out.stages.append({"stage": "model", "status": "skipped", "reason": out.failure})
            out.total_seconds = time.monotonic() - t0
            return out
        out.stages.append({"stage": "model", "status": "llm_call", "note": "semantic understanding & math modeling"})
        m = model_from_nl(text, provider, type_hint=type_hint)
        out.stages.append({"stage": "model", "status": "ok" if m.ok else "failed", **m.trace()})
        if not m.ok:
            out.failure = m.failure or "modeling_failed"
            out.total_seconds = time.monotonic() - t0
            return out
        ptype, instance_payload = m.problem_type, m.payload
        out.llm_usage = {"calls": provider.budget.calls_used, "tokens": provider.budget.tokens_used}
    else:
        ptype = detect_problem_type(payload)
        instance_payload = payload
        out.stages.append({"stage": "model", "status": "structured_input"})

    out.problem_type = ptype
    out.problem_digest = digest_problem(instance_payload)

    # ---- stage 2: schema validation（合法性由 schema 决定，非 LLM）----
    from .problems import get_problem_class

    try:
        problem = get_problem_class(ptype)(**instance_payload)
    except Exception as e:
        out.failure = f"schema_validation_failed: {type(e).__name__}"
        out.stages.append({"stage": "validate", "status": "failed", "error": str(e)[:300]})
        out.total_seconds = time.monotonic() - t0
        return out
    out.stages.append({"stage": "validate", "status": "ok", "features": extract_features(ptype, problem)})

    # ---- stage 3: deterministic solve（AdaptiveAgent，真实预算切片）----
    solve_budget = Budget(max_wall_seconds=solve_wall_seconds)
    report = AdaptiveAgent(budget=solve_budget).run(instance_payload)
    out.stages.append({
        "stage": "solve", "status": "ok" if report.get("best") else "no_incumbent",
        "stop_reason": report.get("stop_reason"),
        "strategy": report.get("strategy"),
        "trace": report.get("trace", []),
    })
    out.stop_reason = report.get("stop_reason")
    best = report.get("best")
    if best is None:
        out.failure = "no_verified_incumbent"
        out.total_seconds = time.monotonic() - t0
        return out
    # 审计 Medium 修复：响应携带完整证据（证书层级 + solution artifact + bound），
    # 之前 verified=true 却不含可复算的解本体。
    # Audit Medium fix: the response now carries the full evidence — certificate
    # tier, bound, and the solution artifact itself (used to be verified=true
    # with no solution payload).
    for entry in report.get("entries", []):
        if entry.get("solver") == best.get("solver"):
            out.best = {
                "solver": entry.get("solver"), "objective": entry.get("objective"),
                "bound": entry.get("bound"), "certificate": entry.get("certificate"),
                "solution": entry.get("solution"),
            }
            break
    else:
        out.best = best

    # ---- stage 4: independent verification（独立复算，与求解器无关）----
    solution = None
    for entry in report.get("entries", []):
        if entry.get("solver") == best.get("solver") and entry.get("solution"):
            solution = entry["solution"]
            break
    if solution is None:
        out.failure = "solution_payload_missing"
        out.total_seconds = time.monotonic() - t0
        return out
    verify = run_verifier(ptype, instance_payload, solution)
    out.verified = verify.ok
    out.verification_violations = list(verify.violations)
    out.stages.append({
        "stage": "verify", "status": "ok" if verify.ok else "rejected",
        "method": "independent recomputation (no solver state)",
        "violations": out.verification_violations,
    })
    out.ok = verify.ok
    out.total_seconds = time.monotonic() - t0
    return out
