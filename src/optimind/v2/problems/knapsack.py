"""0-1 Knapsack: schema, CP-SAT solver, independent verifier, brute-force oracle."""

from __future__ import annotations

from typing import Any

from ortools.sat.python import cp_model
from pydantic import BaseModel, Field, field_validator

from ..base import (
    CERT_ORACLE_CONFIRMED,
    CERT_SOLVER_REPORTED,
    CERT_VERIFIED_FEASIBLE,
    BudgetLedger,
    SolveResult,
    SolveStatus,
    VerifyReport,
    digest_problem,
)
from ..cpsat_util import run_cpsat

PROBLEM_TYPE = "knapsack"


class KnapsackItem(BaseModel):
    id: str = Field(min_length=1)
    weight: int = Field(gt=0)
    value: int = Field(gt=0)


class KnapsackProblem(BaseModel):
    items: list[KnapsackItem] = Field(min_length=1, max_length=10_000)
    capacity: int = Field(ge=0)

    @field_validator("items")
    @classmethod
    def _unique_ids(cls, v: list[KnapsackItem]) -> list[KnapsackItem]:
        ids = [it.id for it in v]
        if len(set(ids)) != len(ids):
            raise ValueError("item ids must be unique")
        return v


# ---------------- solver ----------------


def solve_knapsack(problem: KnapsackProblem, ledger: BudgetLedger) -> SolveResult:
    digest = digest_problem(problem.model_dump())
    model = cp_model.CpModel()
    xs = [model.NewBoolVar(f"x_{i}") for i in range(len(problem.items))]
    model.Add(sum(it.weight * x for it, x in zip(problem.items, xs)) <= problem.capacity)
    model.Maximize(sum(it.value * x for it, x in zip(problem.items, xs)))

    def extract(solver: cp_model.CpSolver) -> dict[str, Any]:
        return {"selected": [problem.items[i].id for i, x in enumerate(xs) if solver.Value(x)]}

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
        notes={"branches": extras["branches"], "conflicts": extras["conflicts"],
               "time_accounting": "solver search only; model build excluded (see V21 audit B-4)"},
    )


# ---------------- verifier (independent recomputation) ----------------


def verify_knapsack(problem: KnapsackProblem, solution: dict[str, Any]) -> VerifyReport:
    if not isinstance(solution, dict) or "selected" not in solution:
        return VerifyReport(False, ("solution must be a dict with key 'selected'",))
    selected = solution["selected"]
    if not isinstance(selected, list):
        return VerifyReport(False, ("'selected' must be a list of item ids",))
    v: list[str] = []
    if len(set(selected)) != len(selected):
        v.append("duplicate item ids in selection")
    by_id = {it.id: it for it in problem.items}
    unknown = sorted({sid for sid in selected if sid not in by_id})
    if unknown:
        v.append(f"unknown item ids: {unknown[:5]}")
    if v:
        return VerifyReport(False, tuple(v))
    total_w = sum(by_id[sid].weight for sid in selected)
    total_v = sum(by_id[sid].value for sid in selected)
    if total_w > problem.capacity:
        v.append(f"weight {total_w} exceeds capacity {problem.capacity}")
    claimed = solution.get("objective")
    if claimed is not None and int(claimed) != total_v:
        v.append(f"claimed objective {claimed} != recomputed {total_v}")
    return VerifyReport(not v, tuple(v))


# ---------------- oracle (exact brute force, independent of CP-SAT) ----------------


def oracle_knapsack(problem: KnapsackProblem) -> dict[str, Any]:
    n = len(problem.items)
    if n > 18:
        raise ValueError(f"oracle supports n<=18, got {n}")
    # 0-1 knapsack: the empty set is always feasible (objective 0), so
    # PROVEN_INFEASIBLE is impossible under this schema.
    best_val, best_sel = 0, []
    for mask in range(1 << n):
        w = val = 0
        sel = []
        for i in range(n):
            if mask >> i & 1:
                it = problem.items[i]
                w += it.weight
                val += it.value
                sel.append(it.id)
        if w <= problem.capacity and val > best_val:
            best_val, best_sel = val, sel
    return {"status": "OPTIMAL", "objective": best_val, "selected": best_sel}
