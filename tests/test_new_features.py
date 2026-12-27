import pytest

from optimind.base import Budget
from optimind.llm.provider import LLMConfig, LLMProvider, TokenBudget
from optimind.problems import detect_problem_type, run_oracle, run_solver, run_verifier
from optimind.problems.assignment import AssignmentProblem, diagnose_assignment_iis
from optimind.problems.jobshop import JobShopProblem, _mwr_warm_start
from optimind.webapi import Limits, _StreamingBodyLimitMiddleware


def test_mwr_warm_start_produces_valid_starts():
    prob = JobShopProblem(
        machines=["m1", "m2", "m3"],
        jobs=[
            {"id": "j1", "operations": [{"id": "o1a", "machine": "m1", "duration": 4}, {"id": "o1b", "machine": "m2", "duration": 6}]},
            {"id": "j2", "operations": [{"id": "o2a", "machine": "m2", "duration": 5}, {"id": "o2b", "machine": "m1", "duration": 3}]},
            {"id": "j3", "operations": [{"id": "o3a", "machine": "m3", "duration": 3}, {"id": "o3b", "machine": "m1", "duration": 2}]},
        ],
    )
    starts = _mwr_warm_start(prob)
    assert len(starts) == 6
    assert starts["o1b"] >= starts["o1a"] + 4
    assert starts["o2b"] >= starts["o2a"] + 5


def test_native_assignment_iis_returns_conflict_core():
    prob = AssignmentProblem(
        agent_ids=["a1", "a2"],
        task_ids=["t1", "t2"],
        costs=[[1, 2], [3, 4]],
        allowed=[[True, False], [True, False]],
        agent_capacity=1,
    )
    core = diagnose_assignment_iis(prob)
    assert core and any("t2" in line for line in core)


def test_mclp_solver_matches_oracle_and_verifier():
    payload = {
        "demand_nodes": [
            {"id": "n1", "weight": 400},
            {"id": "n2", "weight": 390},
            {"id": "n3", "weight": 350},
            {"id": "n4", "weight": 300},
        ],
        "facilities": [
            {"id": "f1", "cost": 50, "covers": ["n1", "n2"]},
            {"id": "f2", "cost": 50, "covers": ["n2", "n3"]},
            {"id": "f3", "cost": 50, "covers": ["n3", "n4"]},
        ],
        "budget": 100,
    }
    assert detect_problem_type(payload) == "mclp"
    oracle = run_oracle("mclp", payload)
    _, solved = run_solver("mclp", payload, Budget(max_wall_seconds=5).opened())
    assert solved.objective == oracle["objective"] == 1440.0
    assert run_verifier("mclp", payload, solved.solution).ok is True
    bad = {"selected_facilities": ["f1", "f2"], "objective": 9999}
    assert run_verifier("mclp", payload, bad).ok is False


def test_provider_token_fallback_when_usage_omitted(monkeypatch):
    class FakeResp:
        status_code = 200

        def json(self):
            return {"content": [{"type": "text", "text": "hello world"}], "stop_reason": "end_turn"}

    monkeypatch.setattr("optimind.llm.provider.httpx.post", lambda *a, **k: FakeResp())
    cfg = LLMConfig(base_url="https://example.invalid", api_key="test-key", model="mock", protocol="anthropic")
    budget = TokenBudget(max_calls=3, max_total_tokens=1000)
    LLMProvider(cfg, budget=budget).complete("Explain optimality", system="Be concise")
    assert budget.calls_used == 1
    assert budget.tokens_used > 0


@pytest.mark.anyio
async def test_streaming_body_limit_rejects_chunked_overflow():
    sent = []

    async def app(scope, receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    mw = _StreamingBodyLimitMiddleware(app, max_bytes=16)
    messages = iter([
        {"type": "http.request", "body": b"x" * 10, "more_body": True},
        {"type": "http.request", "body": b"y" * 10, "more_body": False},
    ])

    async def receive():
        return next(messages)

    async def send(msg):
        sent.append(msg)

    await mw({"type": "http", "method": "POST", "headers": []}, receive, send)
    assert sent[0]["status"] == 413
    assert Limits.BODY_BYTES > 0
