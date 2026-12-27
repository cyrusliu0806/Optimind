"""Assignment problem: schema, CP-SAT solver, independent verifier, permutation oracle."""

from __future__ import annotations

from itertools import permutations
from typing import Any

from ortools.sat.python import cp_model
from pydantic import BaseModel, Field, model_validator

from ..base import (
    CERT_SOLVER_REPORTED,
    CERT_VERIFIED_FEASIBLE,
    BudgetLedger,
    SolveResult,
    SolveStatus,
    VerifyReport,
    digest_problem,
)
from ..cpsat_util import run_cpsat

PROBLEM_TYPE = "assignment"


class AssignmentProblem(BaseModel):
    agent_ids: list[str] = Field(min_length=1, max_length=200)
    task_ids: list[str] = Field(min_length=1, max_length=200)
    costs: list[list[int]]  # costs[a][t], agent a executing task t
    allowed: list[list[bool]] | None = None  # None => all allowed
    agent_capacity: int = Field(default=1, ge=1)

    model_config = {"extra": "forbid"}

    @model_validator(mode="after")
    def _shape(self) -> "AssignmentProblem":
        na, nt = len(self.agent_ids), len(self.task_ids)
        if len(set(self.agent_ids)) != na or len(set(self.task_ids)) != nt:
            raise ValueError("agent_ids and task_ids must be unique")
        if len(self.costs) != na or any(len(r) != nt for r in self.costs):
            raise ValueError("costs must be na x nt")
        if self.allowed is not None:
            if len(self.allowed) != na or any(len(r) != nt for r in self.allowed):
                raise ValueError("allowed must be na x nt")
        if nt > na * self.agent_capacity:
            raise ValueError("infeasible by construction: more tasks than total capacity")
        return self


def _allowed_matrix(problem: AssignmentProblem) -> list[list[bool]]:
    if problem.allowed is None:
        return [[True] * len(problem.task_ids) for _ in problem.agent_ids]
    return problem.allowed


# ---------------- solver ----------------


def solve_assignment(problem: AssignmentProblem, ledger: BudgetLedger) -> SolveResult:
    digest = digest_problem(problem.model_dump())
    allowed = _allowed_matrix(problem)
    na, nt = len(problem.agent_ids), len(problem.task_ids)
    model = cp_model.CpModel()
    xs = {}
    for a in range(na):
        for t in range(nt):
            if allowed[a][t]:
                xs[(a, t)] = model.NewBoolVar(f"x_{a}_{t}")
    for t in range(nt):
        cand = [xs[(a, t)] for a in range(na) if (a, t) in xs]
        if not cand:
            # exhaustive argument: every agent is disallowed for task t
            return SolveResult(
                status=SolveStatus.PROVEN_INFEASIBLE,
                solver="cp-sat",
                problem_digest=digest,
                solve_seconds=0.0,
                termination_reason="exhaustive_argument",
            )
        model.AddExactlyOne(cand)
    for a in range(na):
        model.Add(sum(xs[(a, t)] for t in range(nt) if (a, t) in xs) <= problem.agent_capacity)
    model.Minimize(
        sum(problem.costs[a][t] * x for (a, t), x in xs.items())
    )

    def extract(solver: cp_model.CpSolver) -> dict[str, Any]:
        pairs = [
            {"agent": problem.agent_ids[a], "task": problem.task_ids[t]}
            for (a, t), x in xs.items()
            if solver.Value(x)
        ]
        return {"assignments": pairs}

    outcome, extras = run_cpsat(model, ledger, extractor=extract)
    has_incumbent = outcome.status in (SolveStatus.OPTIMAL, SolveStatus.FEASIBLE)
    solution = extras["solution_payload"] if has_incumbent else None
    if has_incumbent:
        solution = {**solution, "objective": int(outcome.objective)}
    return SolveResult(
        status=outcome.status,
        solver="cp-sat",
        problem_digest=digest,
        solve_seconds=extras["wall_seconds"],
        objective=outcome.objective if has_incumbent else None,
        bound=outcome.bound,
        solution=solution,
        certificate=CERT_SOLVER_REPORTED if outcome.status == SolveStatus.OPTIMAL else (
            CERT_VERIFIED_FEASIBLE if has_incumbent else None
        ),
        termination_reason=outcome.termination_reason,
        deterministic_time=extras["deterministic_time"],
        notes={"branches": extras["branches"], "conflicts": extras["conflicts"]},
    )


def diagnose_assignment_iis(problem: AssignmentProblem) -> list[str]:
    """Native CP-SAT IIS/MUS extraction via assumption literals for infeasible instances."""
    allowed = _allowed_matrix(problem)
    na, nt = len(problem.agent_ids), len(problem.task_ids)
    model = cp_model.CpModel()
    xs = {}
    for a in range(na):
        for t in range(nt):
            if allowed[a][t]:
                xs[(a, t)] = model.NewBoolVar(f"x_{a}_{t}")
    assumptions: dict[int, str] = {}
    for t in range(nt):
        cand = [xs[(a, t)] for a in range(na) if (a, t) in xs]
        if not cand:
            return [f"task:{problem.task_ids[t]} has zero allowed agents"]
        lit = model.NewBoolVar(f"req_task_{t}")
        model.Add(sum(cand) == 1).OnlyEnforceIf(lit)
        model.AddAssumption(lit)
        assumptions[lit.Index()] = f"task:{problem.task_ids[t]} must be assigned"
    for a in range(na):
        lit = model.NewBoolVar(f"cap_agent_{a}")
        model.Add(sum(xs[(a, t)] for t in range(nt) if (a, t) in xs) <= problem.agent_capacity).OnlyEnforceIf(lit)
        model.AddAssumption(lit)
        assumptions[lit.Index()] = f"agent:{problem.agent_ids[a]} capacity<={problem.agent_capacity}"
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.max_time_in_seconds = 2.0
    status = solver.Solve(model)
    if status == cp_model.INFEASIBLE:
        core = solver.SufficientAssumptionsForInfeasibility()
        return [assumptions[idx] for idx in core if idx in assumptions]
    return []


# ---------------- verifier ----------------


def verify_assignment(problem: AssignmentProblem, solution: dict[str, Any]) -> VerifyReport:
    if not isinstance(solution, dict) or "assignments" not in solution:
        return VerifyReport(False, ("solution must be a dict with key 'assignments'",))
    pairs = solution["assignments"]
    if not isinstance(pairs, list):
        return VerifyReport(False, ("'assignments' must be a list of {agent, task} pairs",))
    v: list[str] = []
    agent_ix = {a: i for i, a in enumerate(problem.agent_ids)}
    task_ix = {t: i for i, t in enumerate(problem.task_ids)}
    allowed = _allowed_matrix(problem)
    per_task: dict[str, int] = {}
    per_agent: dict[str, int] = {}
    total = 0
    for p in pairs:
        if not isinstance(p, dict) or "agent" not in p or "task" not in p:
            v.append("malformed pair (missing agent/task)")
            continue
        a, t = p["agent"], p["task"]
        if a not in agent_ix:
            v.append(f"unknown agent {a!r}")
            continue
        if t not in task_ix:
            v.append(f"unknown task {t!r}")
            continue
        per_task[t] = per_task.get(t, 0) + 1
        per_agent[a] = per_agent.get(a, 0) + 1
        if not allowed[agent_ix[a]][task_ix[t]]:
            v.append(f"pair ({a}, {t}) is disallowed")
            continue
        total += problem.costs[agent_ix[a]][task_ix[t]]
    dup_tasks = sorted(t for t, c in per_task.items() if c > 1)
    if dup_tasks:
        v.append(f"tasks assigned more than once: {dup_tasks[:5]}")
    missing = sorted(set(problem.task_ids) - set(per_task))
    if missing:
        v.append(f"tasks not assigned: {missing[:5]}")
    over = sorted(a for a, c in per_agent.items() if c > problem.agent_capacity)
    if over:
        v.append(f"agents over capacity: {over[:5]}")
    claimed = solution.get("objective")
    if claimed is not None and int(claimed) != total:
        v.append(f"claimed objective {claimed} != recomputed {total}")
    return VerifyReport(not v, tuple(v))


# ---------------- oracle (permutation brute force) ----------------


def oracle_assignment(problem: AssignmentProblem) -> dict[str, Any]:
    """Exact for square instances (len(tasks) == len(agents), capacity 1)."""
    na, nt = len(problem.agent_ids), len(problem.task_ids)
    if problem.agent_capacity != 1 or nt != na:
        raise ValueError("oracle supports square instances with capacity 1")
    if nt > 8:
        raise ValueError(f"oracle supports n<=8, got {nt}")
    allowed = _allowed_matrix(problem)
    best_cost, best_pairs = None, None
    for perm in permutations(range(na)):
        # perm[t] = agent index assigned to task t
        ok = all(allowed[perm[t]][t] for t in range(nt))
        if not ok:
            continue
        cost = sum(problem.costs[perm[t]][t] for t in range(nt))
        if best_cost is None or cost < best_cost:
            best_cost, best_pairs = cost, [
                {"agent": problem.agent_ids[perm[t]], "task": problem.task_ids[t]}
                for t in range(nt)
            ]
    if best_cost is None:
        return {"status": SolveStatus.PROVEN_INFEASIBLE.value, "objective": None, "assignments": []}
    return {"status": "OPTIMAL", "objective": best_cost, "assignments": best_pairs}
