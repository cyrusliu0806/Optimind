"""Algorithm Arena: multi-solver comparison with two explicitly separated modes.

- Portfolio Mode:  all candidates share ONE budget (adaptive decision semantics).
- Benchmark Mode:  each candidate gets an equal, independent budget slice
                   (scientifically fair comparison; one solver's overrun can
                   never consume another's budget).

Ranking honesty (V2.1 audit A-1): if a claimed-OPTIMAL entry is worse than a
VERIFIED feasible incumbent, that is a mathematical contradiction — it is
reported as a consistency violation and the entry is excluded from winning.
INVALID solutions can never win. Gap is reported only when a bound exists and
is direction-consistent.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Callable

from .base import Budget, BudgetLedger, SolveResult, SolveStatus, VerifyReport

TOLERANCE = 1e-6

@dataclass(frozen=True)
class ArenaEntry:
    solver: str
    result: SolveResult
    verify: VerifyReport
    allocated_budget: Budget | None = None   # benchmark mode: the slice this entry received
    gap: float | None = None                 # (obj - bound)/|obj| when valid

    @property
    def valid(self) -> bool:
        return self.verify.ok


@dataclass(frozen=True)
class ArenaReport:
    problem_type: str
    mode: str  # "portfolio" | "benchmark"
    entries: tuple[ArenaEntry, ...]
    total_seconds: float
    best: ArenaEntry | None
    consistency_violations: tuple[str, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return {
            "problem_type": self.problem_type,
            "mode": self.mode,
            "entries": [
                {
                    "solver": e.solver,
                    "status": e.result.status.value,
                    "objective": e.result.objective,
                    "bound": e.result.bound,
                    "gap": e.gap,
                    "solve_seconds": round(e.result.solve_seconds, 4),
                    "termination_reason": e.result.termination_reason,
                    "deterministic_time": e.result.deterministic_time,
                    "certificate": e.result.certificate,
                    "valid": e.valid,
                    "violations": list(e.result.violations),
                    "solution": e.result.solution,
                    "allocated_budget_seconds": e.allocated_budget.max_wall_seconds
                    if e.allocated_budget
                    else None,
                }
                for e in self.entries
            ],
            "best": {"solver": self.best.solver, "objective": self.best.result.objective}
            if self.best
            else None,
            "consistency_violations": list(self.consistency_violations),
            "total_seconds": round(self.total_seconds, 4),
        }


Candidate = tuple[str, Callable[[Any, BudgetLedger], SolveResult]]


def _compute_gap(result: SolveResult, sense: str) -> float | None:
    """Relative gap; None unless a finite bound exists and is direction-consistent."""
    if result.objective is None or result.bound is None:
        return None
    if not (math.isfinite(result.objective) and math.isfinite(result.bound)):
        return None
    obj, bnd = result.objective, result.bound
    if sense == "min" and bnd <= obj + TOLERANCE:
        denom = max(abs(obj), 1e-9)
        return (obj - bnd) / denom if obj != 0 else 0.0
    if sense == "max" and bnd >= obj - TOLERANCE:
        denom = max(abs(obj), 1e-9)
        return (bnd - obj) / denom if obj != 0 else 0.0
    return None  # bound contradicts the sense — surfaced via consistency check


def _solve_and_verify(
    name: str,
    fn: Callable[[Any, BudgetLedger], SolveResult],
    problem_obj: Any,
    verifier: Callable[[Any, Any], VerifyReport],
    ledger: BudgetLedger,
    allocated: Budget | None,
    sense: str,
) -> ArenaEntry:
    result = fn(problem_obj, ledger)
    if result.solution is None:
        ok = result.status in (SolveStatus.PROVEN_INFEASIBLE, SolveStatus.TIMEOUT, SolveStatus.UNKNOWN)
        verify = VerifyReport(ok=ok, violations=() if ok else ("no solution to verify",))
    else:
        verify = verifier(problem_obj, result.solution)
        if not verify.ok:
            result = SolveResult(
                status=SolveStatus.INVALID_SOLUTION,
                solver=result.solver,
                problem_digest=result.problem_digest,
                solve_seconds=result.solve_seconds,
                objective=None,
                violations=verify.violations,
            )
    return ArenaEntry(
        solver=name,
        result=result,
        verify=verify,
        allocated_budget=allocated,
        gap=_compute_gap(result, sense) if result.status != SolveStatus.INVALID_SOLUTION else None,
    )


def run_arena(
    problem_type: str,
    problem_obj: Any,
    verifier: Callable[[Any, Any], VerifyReport],
    candidates: list[Candidate],
    budget: Budget,
    *,
    sense: str = "min",
    mode: str = "portfolio",
) -> ArenaReport:
    """Run candidates and rank honestly.

    portfolio mode: one shared ledger, sequential consumption.
    benchmark mode: each candidate gets budget.max_wall_seconds / len(candidates)
                    in a FRESH ledger (equal slices, no cross-consumption).
    """
    if sense not in ("min", "max"):
        raise ValueError("sense must be 'min' or 'max'")
    if mode not in ("portfolio", "benchmark"):
        raise ValueError("mode must be 'portfolio' or 'benchmark'")
    if not candidates:
        raise ValueError("candidates must be non-empty")

    entries: list[ArenaEntry] = []
    t0_ledger = budget.opened()

    if mode == "portfolio":
        for name, fn in candidates:
            entries.append(_solve_and_verify(name, fn, problem_obj, verifier, t0_ledger, None, sense))
    else:  # benchmark: equal independent slices
        slice_seconds = budget.max_wall_seconds / len(candidates)
        for name, fn in candidates:
            slice_budget = Budget(
                max_wall_seconds=slice_seconds,
                max_deterministic_units=(
                    budget.max_deterministic_units / len(candidates)
                    if budget.max_deterministic_units is not None
                    else None
                ),
            )
            slice_ledger = slice_budget.opened()
            entries.append(
                _solve_and_verify(name, fn, problem_obj, verifier, slice_ledger, slice_budget, sense)
            )

    # ---- consistency audit (V2.1 A-1) ----
    violations: list[str] = []
    violating_solvers: set[str] = set()
    verified_incumbents = [
        e for e in entries
        if e.valid and e.result.objective is not None
        and e.result.status in (SolveStatus.FEASIBLE, SolveStatus.OPTIMAL)
    ]
    for e in list(entries):
        if e.result.status != SolveStatus.OPTIMAL or not e.valid or e.result.objective is None:
            continue
        for other in verified_incumbents:
            if other.solver == e.solver:
                continue
            better = (
                other.result.objective < e.result.objective - TOLERANCE
                if sense == "min"
                else other.result.objective > e.result.objective + TOLERANCE
            )
            if better:
                violations.append(
                    f"claimed OPTIMAL by {e.solver} ({e.result.objective}) contradicts verified "
                    f"incumbent by {other.solver} ({other.result.objective}); digest={e.result.problem_digest[:12]}"
                )
                violating_solvers.add(e.solver)

    # ---- honest ranking ----
    eligible = [
        e for e in entries
        if e.valid
        and e.result.objective is not None
        and e.result.status != SolveStatus.INVALID_SOLUTION
        and e.solver not in violating_solvers
    ]
    proven = [e for e in eligible if e.result.status == SolveStatus.OPTIMAL]
    pool = proven or eligible
    best = None
    if pool:
        key = (lambda e: e.result.objective) if sense == "min" else (lambda e: -e.result.objective)
        best = min(pool, key=key)

    return ArenaReport(
        problem_type=problem_type,
        mode=mode,
        entries=tuple(entries),
        total_seconds=t0_ledger.elapsed(),
        best=best,
        consistency_violations=tuple(violations),
    )
