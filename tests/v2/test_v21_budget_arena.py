"""V2.1 tests: real budget interruption, portfolio/benchmark isolation,
consistency audit, new algorithms, adaptive policy, API resource limits."""

from __future__ import annotations

import random
import threading
import time

import pytest
from fastapi.testclient import TestClient

from optimind.v2.agent import AdaptiveAgent, algorithm_candidates, extract_features
from optimind.v2.algorithms import (
    dp_knapsack,
    hungarian_assignment,
    local_search_jobshop,
    local_search_knapsack,
    lpt_dispatch,
    spt_dispatch,
)
from optimind.v2.arena import run_arena
from optimind.v2.base import Budget, SolveResult, SolveStatus, VerifyReport
from optimind.v2.problems.assignment import AssignmentProblem, oracle_assignment
from optimind.v2.problems.jobshop import JobShopProblem, oracle_jobshop
from optimind.v2.problems.knapsack import KnapsackProblem, oracle_knapsack
from optimind.v2.webapi import EXAMPLES, Limits, app

BUDGET = Budget(max_wall_seconds=10.0)


def _kp(payload: dict) -> KnapsackProblem:
    return KnapsackProblem(**payload)


def _rand_knapsack(rng: random.Random, n: int) -> dict:
    return {
        "items": [
            {"id": f"i{i}", "weight": rng.randint(1, 40), "value": rng.randint(1, 60)}
            for i in range(n)
        ],
        "capacity": rng.randint(30, 120),
    }


def _hard_jssp_payload() -> dict:
    """10 machines x 12 jobs x 4 ops (48 ops), durations 20-99 — the instance the
    V2.1 audit probe PROVED interrupts under det=0.0001 (raw stats in audit doc)."""
    rng = random.Random(4)
    machines = [f"m{i}" for i in range(1, 11)]
    return {
        "machines": machines,
        "jobs": [
            {
                "id": f"j{k}",
                "operations": [
                    {"id": f"o{k}_{i}", "machine": rng.choice(machines), "duration": rng.randint(20, 99)}
                    for i in range(4)
                ],
            }
            for k in range(12)
        ],
    }


# ---------------- real budget interruption (audit B-3) ----------------


def test_real_cpsat_budget_interruption_end_to_end():
    payload = _hard_jssp_payload()
    problem = JobShopProblem(**payload)
    ledger = Budget(max_wall_seconds=10.0, max_deterministic_units=0.0001).opened()
    from optimind.v2.problems.jobshop import solve_jobshop

    res = solve_jobshop(problem, ledger)
    assert res.status != SolveStatus.OPTIMAL, "budget must interrupt before proof on this instance"
    assert res.status in (SolveStatus.FEASIBLE, SolveStatus.UNKNOWN, SolveStatus.TIMEOUT)
    assert res.deterministic_time is not None and res.deterministic_time > 0
    assert res.termination_reason in (
        "det_budget", "wall_budget", "solver_stopped_with_incumbent", "budget_exhausted_no_incumbent",
    )
    # det budget is consumed from the shared ledger, not re-granted
    assert ledger.det_used > 0
    # incumbent preserved and independently verified when present
    if res.solution is not None:
        from optimind.v2.problems.jobshop import verify_jobshop

        rep = verify_jobshop(problem, res.solution)
        assert rep.ok, rep.violations


def test_det_budget_shared_across_calls():
    """Two sequential calls on the shared ledger: second call sees reduced det budget."""
    from optimind.v2.problems.jobshop import solve_jobshop

    payload = _hard_jssp_payload()
    problem = JobShopProblem(**payload)
    ledger = Budget(max_wall_seconds=30.0, max_deterministic_units=10.0).opened()
    r1 = solve_jobshop(problem, ledger)
    assert ledger.det_used > 0 and abs(ledger.det_used - (r1.deterministic_time or 0)) < 1e-6
    used_after_first = ledger.det_used
    r2 = solve_jobshop(problem, ledger)  # full re-solve
    assert ledger.det_used > used_after_first  # consumed again, not reset


# ---------------- portfolio vs benchmark isolation (V2.1 §2) ----------------


def _sleeper(problem, ledger):
    time.sleep(min(ledger.remaining_wall(), 5.0))
    return SolveResult(
        status=SolveStatus.TIMEOUT, solver="sleeper", problem_digest="x",
        solve_seconds=0.0,
    )


def test_benchmark_mode_budget_isolation():
    # hard JSSP: solves in ~6ms with a full second, cannot finish with 1ms
    payload = _hard_jssp_payload()
    problem = JobShopProblem(**payload)
    verifier = lambda p, s: VerifyReport(ok=True)  # noqa: E731  (sleeper has no solution)
    real = next(f for n, f in algorithm_candidates("jobshop") if n == "cp-sat")
    jverifier = lambda p, s: __import__(
        "optimind.v2.problems.jobshop", fromlist=["verify_jobshop"]
    ).verify_jobshop(p, s)

    # benchmark: equal slices — the real solver still gets its full 1.0s slice
    report = run_arena(
        "jobshop", problem, jverifier,
        [("sleeper", _sleeper), ("real", real)],
        Budget(max_wall_seconds=2.0),
        sense="min", mode="benchmark",
    )
    by_name = {e.solver: e for e in report.entries}
    assert by_name["real"].result.status == SolveStatus.OPTIMAL
    assert by_name["real"].allocated_budget is not None
    assert abs(by_name["real"].allocated_budget.max_wall_seconds - 1.0) < 1e-6

    # portfolio: shared ledger — sleeper eats the whole budget, real starves
    report2 = run_arena(
        "jobshop", problem, jverifier,
        [("sleeper", _sleeper), ("real", real)],
        Budget(max_wall_seconds=2.0),
        sense="min", mode="portfolio",
    )
    by_name2 = {e.solver: e for e in report2.entries}
    assert by_name2["real"].result.status != SolveStatus.OPTIMAL


def test_benchmark_mode_no_cross_consumption_on_cpsat():
    """With real CP-SAT candidates, benchmark mode gives each the same det budget."""
    payload = _rand_knapsack(random.Random(6), 20)
    problem = _kp(payload)
    cpsat = next(f for n, f in algorithm_candidates("knapsack") if n == "cp-sat")
    report = run_arena(
        "knapsack", problem,
        lambda p, s: __import__("optimind.v2.problems.knapsack", fromlist=["verify_knapsack"]).verify_knapsack(p, s),
        [("cpsat-1", cpsat), ("cpsat-2", cpsat)],
        Budget(max_wall_seconds=4.0),
        sense="max", mode="benchmark",
    )
    dets = [e.result.deterministic_time for e in report.entries]
    assert all(d is not None for d in dets)
    # both slices must have been solved independently with positive det usage
    assert all(d > 0 for d in dets)


# ---------------- consistency audit (V2.1 §1.3) ----------------


def test_arena_flags_optimal_contradiction():
    """min problem: claimed OPTIMAL(100) vs verified FEASIBLE(95) -> violation,
    liar excluded, honest entry wins."""
    payload = _rand_knapsack(random.Random(7), 6)
    problem = _kp(payload)
    ok = lambda p, s: VerifyReport(ok=True)  # noqa: E731
    liar = lambda prob, led: SolveResult(
        status=SolveStatus.OPTIMAL, solver="liar", problem_digest="x",
        solve_seconds=0.0, objective=100.0, solution={"fake": True},
    )
    honest = lambda prob, led: SolveResult(
        status=SolveStatus.FEASIBLE, solver="honest", problem_digest="x",
        solve_seconds=0.0, objective=95.0, solution={"fake": True},
    )
    report = run_arena(
        "knapsack", problem, ok, [("liar", liar), ("honest", honest)],
        BUDGET, sense="min", mode="benchmark",
    )
    assert len(report.consistency_violations) == 1
    assert report.best is not None and report.best.solver == "honest"
    d = report.to_dict()
    assert d["consistency_violations"] and d["best"]["solver"] == "honest"


def test_arena_no_false_consistency_alarm():
    payload = _rand_knapsack(random.Random(8), 6)
    problem = _kp(payload)
    verifier = lambda p, s: __import__(
        "optimind.v2.problems.knapsack", fromlist=["verify_knapsack"]
    ).verify_knapsack(p, s)
    cpsat = next(f for n, f in algorithm_candidates("knapsack") if n == "cp-sat")
    report = run_arena(
        "knapsack", problem, verifier,
        [("a", cpsat), ("b", cpsat)],
        BUDGET, sense="max", mode="benchmark",
    )
    assert report.consistency_violations == ()


def test_arena_gap_reporting():
    payload = _hard_jssp_payload()
    problem = JobShopProblem(**payload)
    verifier = lambda p, s: __import__(
        "optimind.v2.problems.jobshop", fromlist=["verify_jobshop"]
    ).verify_jobshop(p, s)
    interrupted = Budget(max_wall_seconds=10.0, max_deterministic_units=0.0001)
    cpsat = next(f for n, f in algorithm_candidates("jobshop") if n == "cp-sat")
    report = run_arena(
        "jobshop", problem, verifier, [("cp-sat", cpsat)],
        interrupted, sense="min", mode="portfolio",
    )
    entry = report.entries[0]
    if entry.result.status == SolveStatus.FEASIBLE:
        assert entry.gap is not None and entry.gap > 0  # incumbent above proven bound


# ---------------- new algorithms (V2.1 §3) ----------------


@pytest.mark.parametrize("seed", [101, 202, 303])
def test_dp_and_hungarian_match_oracles(seed: int):
    rng = random.Random(seed)
    kp_payload = _rand_knapsack(rng, rng.randint(5, 12))
    kprob = _kp(kp_payload)
    dp = dp_knapsack(kprob, BUDGET.opened())
    orc = oracle_knapsack(kprob)
    assert dp.status == SolveStatus.OPTIMAL and dp.objective == orc["objective"]

    ap_payload = {
        "agent_ids": [f"a{i}" for i in range(rng.randint(3, 6))],
        "task_ids": [f"t{i}" for i in range(rng.randint(3, 6))],
    }
    n = max(len(ap_payload["agent_ids"]), len(ap_payload["task_ids"]))
    ap_payload["task_ids"] = [f"t{i}" for i in range(n)]
    ap_payload["agent_ids"] = [f"a{i}" for i in range(n)]
    ap_payload["costs"] = [[rng.randint(1, 30) for _ in range(n)] for _ in range(n)]
    aprob = AssignmentProblem(**ap_payload)
    hun = hungarian_assignment(aprob, BUDGET.opened())
    aorc = oracle_assignment(aprob)
    assert hun.status == SolveStatus.OPTIMAL and hun.objective == aorc["objective"]


def test_hungarian_handles_idle_agents_blocked_and_infeasible():
    # idle agent: 3 agents, 2 tasks -> optimal, one agent unused
    p = AssignmentProblem(
        agent_ids=["a1", "a2", "a3"], task_ids=["t1", "t2"],
        costs=[[5, 1], [1, 5], [9, 9]], agent_capacity=1,
    )
    res = hungarian_assignment(p, BUDGET.opened())
    assert res.status == SolveStatus.OPTIMAL and res.objective == 2.0
    # blocked cell forces costlier pairing: a1 only allowed t2 (100), a2 must
    # take t1 (100) -> optimum 200, blocked pairing (1+1) correctly rejected
    p2 = AssignmentProblem(
        agent_ids=["a1", "a2"], task_ids=["t1", "t2"],
        costs=[[1, 100], [100, 1]],
        allowed=[[False, True], [True, True]], agent_capacity=1,
    )
    res2 = hungarian_assignment(p2, BUDGET.opened())
    assert res2.status == SolveStatus.OPTIMAL and res2.objective == 200.0
    # infeasible: one task with no allowed agent (big-M proof)
    p3 = AssignmentProblem(
        agent_ids=["a1", "a2"], task_ids=["t1", "t2"],
        costs=[[1, 2], [3, 4]],
        allowed=[[True, False], [True, False]], agent_capacity=1,
    )
    res3 = hungarian_assignment(p3, BUDGET.opened())
    assert res3.status == SolveStatus.PROVEN_INFEASIBLE
    # capacity != 1 refused honestly
    p4 = AssignmentProblem(
        agent_ids=["a1", "a2"], task_ids=["t1", "t2", "t3"],
        costs=[[1, 2, 3], [4, 5, 6]], agent_capacity=2,
    )
    res4 = hungarian_assignment(p4, BUDGET.opened())
    assert res4.status == SolveStatus.UNKNOWN and res4.termination_reason == "unsupported_shape"


def test_knapsack_local_search_beats_greedy_or_ties():
    payload = _rand_knapsack(random.Random(9), 20)
    problem = _kp(payload)
    ls = local_search_knapsack(problem, BUDGET.opened())
    greedy = next(f for n, f in algorithm_candidates("knapsack") if n == "greedy-ratio")(problem, BUDGET.opened())
    assert ls.status == SolveStatus.FEASIBLE
    assert ls.objective is not None and greedy.objective is not None
    assert ls.objective >= greedy.objective
    from optimind.v2.problems.knapsack import verify_knapsack

    assert verify_knapsack(problem, ls.solution).ok


def test_jobshop_dispatchers_and_local_search():
    payload = _hard_jssp_payload()
    problem = JobShopProblem(**payload)
    from optimind.v2.problems.jobshop import verify_jobshop

    for fn in (spt_dispatch, lpt_dispatch):
        res = fn(problem, BUDGET.opened())
        assert res.status == SolveStatus.FEASIBLE
        assert verify_jobshop(problem, res.solution).ok
    ls = local_search_jobshop(problem, Budget(max_wall_seconds=3.0).opened())
    spt = spt_dispatch(problem, BUDGET.opened())
    assert ls.status == SolveStatus.FEASIBLE
    assert verify_jobshop(problem, ls.solution).ok
    assert ls.objective is not None and spt.objective is not None
    assert ls.objective <= spt.objective  # local search never worsens the seed


# ---------------- adaptive policy (V2.1 §4) ----------------


def test_adaptive_knapsack_prefers_exact_dp_on_small_instances():
    payload = _rand_knapsack(random.Random(10), 8)
    report = AdaptiveAgent(budget=BUDGET).run(payload)
    assert report["strategy"] == "adaptive"
    first_solve = next(s for s in report["trace"] if s["step"] == "solve")
    assert first_solve["solver"] == "dp-exact"
    assert first_solve["reason"]
    assert report["stop_reason"] == "proven"
    assert report["best"] is not None
    orc = oracle_knapsack(_kp(payload))
    assert report["best"]["objective"] == orc["objective"]
    # oracle-confirmed tier (audit S-1)
    assert report["entries"][0]["certificate"] == "ORACLE_CONFIRMED_OPTIMALITY"


def test_adaptive_assignment_uses_hungarian_then_cpsat():
    payload = {
        "agent_ids": [f"a{i}" for i in range(5)],
        "task_ids": [f"t{i}" for i in range(5)],
        "costs": [[random.Random(1).randint(1, 20) for _ in range(5)] for _ in range(5)],
    }
    report = AdaptiveAgent(budget=BUDGET).run(payload)
    solvers = [s["solver"] for s in report["trace"] if s["step"] == "solve"]
    assert solvers[0] == "hungarian"
    assert report["stop_reason"] == "proven"
    orc = oracle_assignment(AssignmentProblem(**payload))
    assert report["best"]["objective"] == orc["objective"]


def test_adaptive_jobshop_pipeline_and_trace():
    payload = _hard_jssp_payload()
    report = AdaptiveAgent(budget=Budget(max_wall_seconds=6.0)).run(payload)
    solvers = [s["solver"] for s in report["trace"] if s["step"] == "solve"]
    assert solvers[0] == "spt-dispatch"
    assert "cp-sat" in solvers
    assert all("reason" in s for s in report["trace"] if s["step"] == "solve")
    assert report["features"]["n_ops"] == 48
    # every incumbent in trace verified valid
    assert all(s["valid"] for s in report["trace"] if s["step"] == "solve" and s.get("objective") is not None)


def test_extract_features_shapes():
    f = extract_features("knapsack", _kp(_rand_knapsack(random.Random(1), 5)))
    assert {"n_items", "capacity", "dp_cells", "capacity_ratio"} <= set(f)
    f2 = extract_features("assignment", AssignmentProblem(**EXAMPLES["assignment"]))
    assert f2["allowed_ratio"] < 1.0
    f3 = extract_features("jobshop", JobShopProblem(**EXAMPLES["jobshop"]))
    assert f3["n_ops"] == 4 and f3["n_machines"] == 2


# ---------------- API resource limits (V2.1 §7) ----------------


@pytest.fixture()
def client() -> TestClient:
    return TestClient(app)


def test_api_health_exposes_limits(client: TestClient):
    body = client.get("/api/v2/health").json()
    assert body["limits"]["max_concurrency"] == Limits.MAX_CONCURRENCY


def test_api_body_size_cap(client: TestClient):
    big = {"problem": {"items": [{"id": "x" * 400, "weight": 1, "value": 1} for _ in range(4000)], "capacity": 5}}
    r = client.post("/api/v2/solve", json=big)
    assert r.status_code == 413


def test_api_instance_caps(client: TestClient):
    payload = {
        "items": [{"id": f"i{i}", "weight": 1, "value": 1} for i in range(Limits.KNAPSACK_ITEMS + 1)],
        "capacity": 10,
    }
    r = client.post("/api/v2/solve", json={"problem": payload})
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is False and "exceed cap" in body["error"]


def test_api_concurrency_cap(client: TestClient):
    sem = __import__("optimind.v2.webapi", fromlist=["_solve_semaphore"])._solve_semaphore
    # hold ALL slots (limit is 2), then a request must be rejected as busy
    with sem, sem:
        r = client.post("/api/v2/solve", json={"problem": EXAMPLES["knapsack"]})
    assert r.status_code == 429


def test_api_strategy_selector(client: TestClient):
    r = client.post("/api/v2/solve", json={"problem": EXAMPLES["knapsack"], "strategy": "adaptive"})
    body = r.json()
    assert body["ok"] and body["strategy"] == "adaptive" and body["stop_reason"] == "proven"
    r2 = client.post("/api/v2/solve", json={"problem": EXAMPLES["knapsack"], "strategy": "fixed-single"})
    body2 = r2.json()
    assert body2["ok"] and body2["strategy"] == "fixed-single"
    assert [e["solver"] for e in body2["entries"]] == ["cp-sat"]


def test_api_arena_endpoint_modes(client: TestClient):
    body = {
        "problem": EXAMPLES["assignment"],
        "budget": {"max_wall_seconds": 8},
        "mode": "benchmark",
        "algorithms": ["cp-sat", "hungarian"],
    }
    r = client.post("/api/v2/arena", json=body)
    data = r.json()
    assert data["ok"] and data["mode"] == "benchmark"
    by = {e["solver"]: e for e in data["entries"]}
    assert by["cp-sat"]["status"] == by["hungarian"]["status"] == "OPTIMAL"
    assert by["cp-sat"]["objective"] == by["hungarian"]["objective"]
    # unknown algorithm rejected with available list
    r2 = client.post("/api/v2/arena", json={**body, "algorithms": ["nope"]})
    assert r2.json()["ok"] is False


def test_api_oracle_reports_worst_case(client: TestClient):
    r = client.post("/api/v2/oracle", json={"problem": EXAMPLES["jobshop"]})
    body = r.json()
    assert body["ok"] and "worst_case" in body


def test_api_invalid_schema_is_structured(client: TestClient):
    r = client.post("/api/v2/solve", json={"problem": {"items": [{"id": "a"}], "capacity": 1}})
    body = r.json()
    assert body["ok"] is False and "invalid instance" in body["error"]
