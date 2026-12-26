"""V2 engine P0 tests: solver correctness vs oracles, verifier rejection power,
honest status taxonomy, budget discipline."""

from __future__ import annotations

import random

import pytest

from optimind.v2 import Budget, PortfolioAgent, detect_problem_type, run_oracle, run_verifier
from optimind.v2.base import SolveResult, SolveStatus
from optimind.v2.problems.assignment import AssignmentProblem, oracle_assignment, solve_assignment
from optimind.v2.problems.jobshop import JobShopProblem, oracle_jobshop, solve_jobshop
from optimind.v2.problems.knapsack import KnapsackProblem, oracle_knapsack, solve_knapsack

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


# ---------------- knapsack ----------------


def test_knapsack_matches_oracle_on_random_instances():
    rng = random.Random(20261226)
    for _ in range(8):
        payload = _rand_knapsack(rng, rng.randint(5, 12))
        problem = _kp(payload)
        led = BUDGET.opened()
        res = solve_knapsack(problem, led)
        orc = oracle_knapsack(problem)
        assert res.status == SolveStatus.OPTIMAL, f"expected proof on tiny instance, got {res.status}"
        assert res.objective == orc["objective"]
        rep = run_verifier("knapsack", payload, res.solution)
        assert rep.ok, rep.violations


def test_knapsack_nothing_fits_is_optimal_zero_not_infeasible():
    """0-1 knapsack semantics: the empty set is always feasible (objective 0)."""
    payload = {
        "items": [{"id": "a", "weight": 10, "value": 5}, {"id": "b", "weight": 10, "value": 6}],
        "capacity": 5,
    }
    res = solve_knapsack(_kp(payload), BUDGET.opened())
    assert res.status == SolveStatus.OPTIMAL
    assert res.objective == 0
    assert res.solution["selected"] == []
    assert oracle_knapsack(_kp(payload)) == {"status": "OPTIMAL", "objective": 0, "selected": []}


def test_assignment_proven_infeasible_when_task_has_no_allowed_agent():
    payload = _rand_assignment(random.Random(1), 3)
    payload["allowed"] = [[True, True, True], [True, True, True], [False, False, False]]
    problem = AssignmentProblem(**payload)
    res = solve_assignment(problem, BUDGET.opened())
    assert res.status == SolveStatus.PROVEN_INFEASIBLE
    assert res.proven and res.objective is None


def test_knapsack_verifier_rejects_tampering():
    payload = _rand_knapsack(random.Random(7), 8)
    problem = _kp(payload)
    res = solve_knapsack(problem, BUDGET.opened())
    assert res.solution is not None
    base = dict(res.solution)

    # exceed capacity
    heavy = max(problem.items, key=lambda it: it.weight)
    bad_weight = {"selected": base["selected"] + [heavy.id], "objective": base["objective"]}
    rep = run_verifier("knapsack", payload, bad_weight)
    if rep.ok:  # only possible if heavy actually fits; then pick another mutation
        bad_dup = {"selected": base["selected"] + [base["selected"][0]], "objective": base["objective"]}
        rep = run_verifier("knapsack", payload, bad_dup)
    assert not rep.ok

    # wrong objective claim
    bad_obj = {"selected": base["selected"], "objective": base["objective"] + 1}
    assert not run_verifier("knapsack", payload, bad_obj).ok

    # unknown id
    bad_id = {"selected": ["ghost-item"], "objective": 0}
    assert not run_verifier("knapsack", payload, bad_id).ok


def test_budget_plumbing_respects_wall_limit_and_records_digest():
    """Wall budget is forwarded to the solver, elapsed time is accounted, and the
    problem digest is reproducible. Status honesty itself is unit-tested directly
    in test_status_mapping_is_honest (CP-SAT-internal stopping behaviour is not
    our contract)."""
    from optimind.v2.base import digest_problem

    payload = _toy_jobshop()
    res = solve_jobshop(JobShopProblem(**payload), Budget(max_wall_seconds=5.0).opened())
    assert res.status == SolveStatus.OPTIMAL
    assert 0.0 <= res.solve_seconds <= 5.5
    assert res.problem_digest == digest_problem(payload)


class _FakeSolver:
    def __init__(self, objective=None, bound=None):
        self._obj, self._bound = objective, bound

    def ObjectiveValue(self):
        return self._obj

    def BestObjectiveBound(self):
        return self._bound


class _ExhaustedLedger:
    def exhausted(self):
        return True

    def remaining_det(self):
        return None


class _FreshLedger:
    def exhausted(self):
        return False

    def remaining_det(self):
        return None


def test_status_mapping_is_honest():
    """The critical honesty rules, unit-tested directly (no solver-speed luck)."""
    from ortools.sat.python import cp_model

    from optimind.v2.budget import map_cpsat_outcome

    led_x, led_ok = _ExhaustedLedger(), _FreshLedger()

    # UNKNOWN + exhausted + no incumbent -> TIMEOUT (never "infeasible")
    out = map_cpsat_outcome(_FakeSolver(bound=-1e6), cp_model.UNKNOWN, False, led_x)
    assert out.status == SolveStatus.TIMEOUT and out.objective is None

    # UNKNOWN + not exhausted + no incumbent -> UNKNOWN
    out = map_cpsat_outcome(_FakeSolver(), cp_model.UNKNOWN, False, led_ok)
    assert out.status == SolveStatus.UNKNOWN

    # UNKNOWN but an incumbent exists -> FEASIBLE (never OPTIMAL)
    out = map_cpsat_outcome(_FakeSolver(objective=42.0, bound=35.0), cp_model.UNKNOWN, True, led_ok)
    assert out.status == SolveStatus.FEASIBLE and out.objective == 42.0

    # INFEASIBLE -> PROVEN_INFEASIBLE (only from a real proof)
    out = map_cpsat_outcome(_FakeSolver(), cp_model.INFEASIBLE, False, led_ok)
    assert out.status == SolveStatus.PROVEN_INFEASIBLE

    # OPTIMAL from CP-SAT -> OPTIMAL with bound
    out = map_cpsat_outcome(_FakeSolver(objective=7.0, bound=7.0), cp_model.OPTIMAL, True, led_ok)
    assert out.status == SolveStatus.OPTIMAL

    # FEASIBLE from CP-SAT stays FEASIBLE even under exhausted budget
    out = map_cpsat_outcome(_FakeSolver(objective=5.0, bound=3.0), cp_model.FEASIBLE, True, led_x)
    assert out.status == SolveStatus.FEASIBLE


# ---------------- assignment ----------------


def _rand_assignment(rng: random.Random, n: int, allow_block: bool = False) -> dict:
    costs = [[rng.randint(1, 20) for _ in range(n)] for _ in range(n)]
    allowed = None
    if allow_block:
        allowed = [[True] * n for _ in range(n)]
        # block a random cell but keep every row/column feasible by only blocking one cell
        i, j = rng.randrange(n), rng.randrange(n)
        allowed[i][j] = False
    return {"agent_ids": [f"a{i}" for i in range(n)], "task_ids": [f"t{i}" for i in range(n)], "costs": costs, "allowed": allowed}


@pytest.mark.parametrize("seed", [11, 22, 33])
def test_assignment_matches_oracle(seed: int):
    rng = random.Random(seed)
    payload = _rand_assignment(rng, rng.randint(3, 6))
    problem = AssignmentProblem(**payload)
    res = solve_assignment(problem, BUDGET.opened())
    orc = oracle_assignment(problem)
    assert res.status == SolveStatus.OPTIMAL
    assert res.objective == orc["objective"]
    assert run_verifier("assignment", payload, res.solution).ok


def test_assignment_verifier_rejects_double_assignment_and_disallowed():
    payload = _rand_assignment(random.Random(5), 4, allow_block=True)
    problem = AssignmentProblem(**payload)
    res = solve_assignment(problem, BUDGET.opened())
    assert res.status == SolveStatus.OPTIMAL
    good = res.solution["assignments"]

    # double assignment: same task twice
    bad = {"assignments": good + [dict(good[0])], "objective": res.objective}
    rep = run_verifier("assignment", payload, bad)
    assert not rep.ok and any("more than once" in v for v in rep.violations)

    # disallowed pair: find one blocked cell
    blocked = next(
        (a, t)
        for a, row in enumerate(payload["allowed"])
        for t, ok in enumerate(row)
        if not ok
    )
    dis = {"assignments": [{"agent": payload["agent_ids"][blocked[0]], "task": payload["task_ids"][blocked[1]]}], "objective": 0}
    rep = run_verifier("assignment", payload, dis)
    assert not rep.ok and any("disallowed" in v for v in rep.violations)

    # missing task coverage
    miss = {"assignments": good[:-1], "objective": res.objective}
    rep = run_verifier("assignment", payload, miss)
    assert not rep.ok and any("not assigned" in v for v in rep.violations)


def test_assignment_infeasible_by_construction_rejected_at_schema():
    payload = _rand_assignment(random.Random(1), 3)
    payload["agent_ids"] = payload["agent_ids"][:2]  # 2 agents, 3 tasks, capacity 1
    with pytest.raises(ValueError):
        AssignmentProblem(**payload)


# ---------------- jobshop ----------------


def _toy_jobshop() -> dict:
    return {
        "machines": ["m1", "m2"],
        "jobs": [
            {"id": "j1", "operations": [{"id": "o1", "machine": "m1", "duration": 3}, {"id": "o2", "machine": "m2", "duration": 2}]},
            {"id": "j2", "operations": [{"id": "o3", "machine": "m2", "duration": 4}, {"id": "o4", "machine": "m1", "duration": 1}]},
        ],
    }


def test_jobshop_matches_enumeration_oracle():
    payload = _toy_jobshop()
    problem = JobShopProblem(**payload)
    res = solve_jobshop(problem, BUDGET.opened())
    orc = oracle_jobshop(problem)
    assert res.status == SolveStatus.OPTIMAL
    # m2 load = 4+2 = 6 is a valid lower bound and achievable: o3 0-4, o2 4-6,
    # o1 0-3 (ends before o2), o4 4-5 (m1 free, after o3 per j2 precedence)
    assert res.objective == orc["makespan"] == 6
    assert run_verifier("jobshop", payload, res.solution).ok


def test_jobshop_verifier_rejects_overlap_and_precedence_and_wrong_makespan():
    payload = _toy_jobshop()
    sched = [
        {"op": "o1", "machine": "m1", "start": 0, "end": 3},
        {"op": "o2", "machine": "m2", "start": 0, "end": 2},   # violates o1->o2 precedence
        {"op": "o3", "machine": "m2", "start": 0, "end": 4},   # overlaps o2 on m2
        {"op": "o4", "machine": "m1", "start": 3, "end": 4},
    ]
    bad = {"schedule": sched, "makespan": 4}
    rep = run_verifier("jobshop", payload, bad)
    assert not rep.ok
    assert any("precedence" in v for v in rep.violations)
    assert any("overlap" in v for v in rep.violations)

    wrong_mk = {
        "schedule": [
            {"op": "o1", "machine": "m1", "start": 0, "end": 3},
            {"op": "o2", "machine": "m2", "start": 3, "end": 5},
            {"op": "o3", "machine": "m2", "start": 5, "end": 9},
            {"op": "o4", "machine": "m1", "start": 3, "end": 4},
        ],
        "makespan": 8,  # actual 9
    }
    rep = run_verifier("jobshop", payload, wrong_mk)
    assert not rep.ok and any("makespan" in v for v in rep.violations)


def test_jobshop_duration_tampering_rejected():
    payload = _toy_jobshop()
    sched = [
        {"op": "o1", "machine": "m1", "start": 0, "end": 2},  # declared 3
        {"op": "o2", "machine": "m2", "start": 3, "end": 5},
        {"op": "o3", "machine": "m2", "start": 5, "end": 9},
        {"op": "o4", "machine": "m1", "start": 3, "end": 4},
    ]
    rep = run_verifier("jobshop", payload, {"schedule": sched, "makespan": 9})
    assert not rep.ok and any("duration" in v for v in rep.violations)


# ---------------- detection + agent loop + arena ----------------


def test_detect_problem_type():
    assert detect_problem_type(_rand_knapsack(random.Random(1), 4)) == "knapsack"
    assert detect_problem_type(_rand_assignment(random.Random(1), 4)) == "assignment"
    assert detect_problem_type(_toy_jobshop()) == "jobshop"
    with pytest.raises(ValueError):
        detect_problem_type({"foo": 1})


def test_portfolio_agent_closed_loop():
    payload = _rand_knapsack(random.Random(9), 14)
    report = PortfolioAgent(budget=BUDGET).run(payload)
    assert report["problem_type"] == "knapsack"
    statuses = {e["solver"]: e["status"] for e in report["entries"]}
    assert statuses["cp-sat"] == "OPTIMAL"
    assert statuses["greedy-ratio"] == "FEASIBLE"
    # greedy must never beat the proven optimum
    obj = {e["solver"]: e["objective"] for e in report["entries"]}
    assert obj["greedy-ratio"] <= obj["cp-sat"]
    assert report["best"]["solver"] == "cp-sat"
    assert report["problem_digest"]
    assert any(s["step"] == "classify" for s in report["trace"])


def test_portfolio_agent_assignment_loop():
    payload = _rand_assignment(random.Random(2), 5)
    report = PortfolioAgent(budget=BUDGET).run(payload)
    assert report["problem_type"] == "assignment"
    assert report["best"]["solver"] == "cp-sat"
    orc = run_oracle("assignment", payload)
    assert report["best"]["objective"] == orc["objective"]


def test_arena_marks_invalid_never_wins():
    from optimind.v2.agent import GreedyKnapsackSolver
    from optimind.v2.arena import run_arena

    payload = _rand_knapsack(random.Random(4), 8)
    problem = _kp(payload)
    report = run_arena(
        "knapsack",
        problem,
        lambda p, s: run_verifier("knapsack", payload, s),
        [
            ("liar", lambda prob, led: SolveResult(
                status=SolveStatus.FEASIBLE, solver="liar",
                problem_digest="x", solve_seconds=0.0, objective=99999.0,
                solution={"selected": [], "objective": 99999},
            )),
            ("greedy", GreedyKnapsackSolver().solve),
        ],
        BUDGET,
        sense="max",
    )
    by_name = {e.solver: e for e in report.entries}
    assert not by_name["liar"].valid
    assert report.best.solver == "greedy"  # the liar (INVALID) must never win
