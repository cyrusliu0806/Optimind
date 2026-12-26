"""Shared CP-SAT invocation helper.

V2.1 audit fixes:
- deterministic budget is CONSUMED from the shared ledger (not re-granted per call);
- response deterministic_time is recorded for auditability;
- CPU discipline: single worker by default.
"""

from __future__ import annotations

import time
from typing import Any, Callable

from ortools.sat.python import cp_model

from .base import BudgetLedger
from .budget import CpsatOutcome, map_cpsat_outcome

Extractor = Callable[[cp_model.CpSolver], Any]


def run_cpsat(
    model: cp_model.CpModel,
    ledger: BudgetLedger,
    *,
    extractor: Extractor | None = None,
    num_workers: int = 1,
) -> tuple[CpsatOutcome, dict]:
    """Solve `model` under the ledger's shared wall + deterministic budget.

    `extractor(solver)` is invoked exactly once when an incumbent exists, and its
    return value is placed in extras["solution_payload"].
    MODEL_INVALID is a programming error and raises.
    """
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = num_workers  # CPU discipline: single thread
    solver.parameters.max_time_in_seconds = max(0.001, ledger.remaining_wall())

    det_rem = ledger.remaining_det()
    if det_rem is not None:
        solver.parameters.max_deterministic_time = max(1e-6, det_rem)

    t0 = time.monotonic()
    status = solver.Solve(model)
    wall = time.monotonic() - t0

    if status == cp_model.MODEL_INVALID:
        raise ValueError(f"CP-SAT model invalid: {solver.ResponseStats()}")

    has_incumbent = status in (cp_model.OPTIMAL, cp_model.FEASIBLE)
    if not has_incumbent and hasattr(solver, "HasSolution"):
        # UNKNOWN/other can still carry an incumbent found mid-search
        has_incumbent = bool(solver.HasSolution())

    det_time = float(solver.ResponseProto().deterministic_time)
    ledger.consume_det(det_time)

    outcome = map_cpsat_outcome(solver, status, has_incumbent, ledger)
    extras: dict = {
        "wall_seconds": wall,
        "branches": solver.NumBranches(),
        "conflicts": solver.NumConflicts(),
        "deterministic_time": det_time,
        "solution_payload": extractor(solver) if has_incumbent and extractor else None,
    }
    return outcome, extras
