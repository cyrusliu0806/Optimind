"""Honest mapping from CP-SAT outcomes to the V2 status taxonomy."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

from ortools.sat.python import cp_model

from .base import BudgetLedger, SolveStatus


@dataclass(frozen=True)
class CpsatOutcome:
    status: SolveStatus
    objective: float | None
    bound: float | None
    termination_reason: str


def map_cpsat_outcome(
    solver: cp_model.CpSolver, status: int, has_incumbent: bool, ledger: BudgetLedger
) -> CpsatOutcome:
    """Map a finished CP-SAT run onto the honest status taxonomy.

    Rules:
    - OPTIMAL: CP-SAT reported optimality (solver-reported, NOT an independent proof).
    - FEASIBLE: incumbent exists but optimality unproven (incl. budget-expiry with incumbent).
    - PROVEN_INFEASIBLE: only from CP-SAT's INFEASIBLE verdict (a proof).
    - TIMEOUT: budget exhausted with no incumbent.
    - UNKNOWN: solver stopped without incumbent and without exhausting the budget.
    """
    objective = solver.ObjectiveValue() if has_incumbent else None
    raw_bound = solver.BestObjectiveBound()
    # UNKNOWN runs can report ±inf bounds — not JSON-safe, not informative
    bound = raw_bound if (raw_bound is not None and math.isfinite(raw_bound)) else None

    if status == cp_model.OPTIMAL:
        assert objective is not None
        return CpsatOutcome(SolveStatus.OPTIMAL, objective, bound, "solver_proved")
    if status == cp_model.FEASIBLE:
        # CP-SAT stopped early with a good incumbent; optimality unproven by construction.
        reason = "det_budget" if _det_exhausted(ledger) else "wall_budget"
        return CpsatOutcome(SolveStatus.FEASIBLE, objective, bound, reason)
    if status == cp_model.INFEASIBLE:
        return CpsatOutcome(SolveStatus.PROVEN_INFEASIBLE, None, None, "solver_proved")
    # status UNKNOWN (MODEL_INVALID is handled by the caller)
    if has_incumbent:
        return CpsatOutcome(SolveStatus.FEASIBLE, objective, bound, "solver_stopped_with_incumbent")
    if ledger.exhausted():
        return CpsatOutcome(SolveStatus.TIMEOUT, None, bound, "budget_exhausted_no_incumbent")
    return CpsatOutcome(SolveStatus.UNKNOWN, None, None, "solver_stopped")


def _det_exhausted(ledger: BudgetLedger) -> bool:
    rem = ledger.remaining_det()
    return rem is not None and rem <= 0.0
