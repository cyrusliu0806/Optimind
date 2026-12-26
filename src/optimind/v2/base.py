"""Optimind V2 — unified optimization problem abstraction (P0).

Design rules (enforced by tests):
- Honest status taxonomy: OPTIMAL only with a proof (bound == objective);
  PROVEN_INFEASIBLE only from a solver infeasibility proof; a timed-out run
  with an incumbent reports FEASIBLE, without an incumbent reports TIMEOUT.
- Verifiers are independent: they recompute feasibility/objective from the
  raw problem data and never read solver-internal state.
- Oracles are exact and independent of CP-SAT (brute force), used only on
  instances small enough to enumerate.
"""

from __future__ import annotations

import hashlib
import json
import time
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Callable, Protocol


class SolveStatus(str, Enum):
    OPTIMAL = "OPTIMAL"                          # proof: bound == objective
    FEASIBLE = "FEASIBLE"                        # verified incumbent, optimality unproven
    UNKNOWN = "UNKNOWN"                          # no incumbent, no infeasibility proof, budget not exhausted
    TIMEOUT = "TIMEOUT"                          # budget exhausted, no incumbent
    PROVEN_INFEASIBLE = "PROVEN_INFEASIBLE"      # solver proved no feasible solution exists
    INVALID_SOLUTION = "INVALID_SOLUTION"        # verifier rejected a candidate solution


PROOF_STATUSES = frozenset({SolveStatus.OPTIMAL, SolveStatus.PROVEN_INFEASIBLE})


@dataclass(frozen=True)
class Budget:
    """Shared budget across all algorithms in one run.

    max_wall_seconds: wall-clock budget (hard stop, monotonic clock).
    max_deterministic_units: CP-SAT `max_deterministic_time` analogue used as an
        iteration-like budget that is reproducible across machines. Shared
        across all solver calls through the ledger (consumed, not re-granted).
    """

    max_wall_seconds: float = 10.0
    max_deterministic_units: float | None = None

    def opened(self) -> "BudgetLedger":
        return BudgetLedger(budget=self)


@dataclass
class BudgetLedger:
    budget: Budget
    started_at: float = field(default_factory=time.monotonic)
    det_used: float = 0.0

    def elapsed(self) -> float:
        return time.monotonic() - self.started_at

    def remaining_wall(self) -> float:
        return max(0.0, self.budget.max_wall_seconds - self.elapsed())

    def remaining_det(self) -> float | None:
        if self.budget.max_deterministic_units is None:
            return None
        return max(0.0, self.budget.max_deterministic_units - self.det_used)

    def consume_det(self, units: float) -> None:
        if units > 0:
            self.det_used += units

    def exhausted(self) -> bool:
        wall_out = self.elapsed() >= self.budget.max_wall_seconds
        det_out = (
            self.budget.max_deterministic_units is not None
            and self.det_used >= self.budget.max_deterministic_units
        )
        return wall_out or det_out


# Certificate vocabulary (honest, per V2.1 audit S-1): a CP-SAT OPTIMAL status
# is solver-REPORTED optimality, never an independent formal proof. Only
# oracle agreement (exact brute force) upgrades an instance to ORACLE_CONFIRMED.
CERT_SOLVER_REPORTED = "CP_SAT_SOLVER_REPORTED_OPTIMALITY"
CERT_ORACLE_CONFIRMED = "ORACLE_CONFIRMED_OPTIMALITY"
CERT_VERIFIED_FEASIBLE = "INDEPENDENT_VERIFIER_FEASIBILITY"
# Exact combinatorial algorithms (DP / Hungarian): optimal by algorithmic
# correctness proof, a different tier from a CP-SAT solver report.
CERT_EXACT_ALGORITHM = "EXACT_ALGORITHM_OPTIMALITY"


@dataclass(frozen=True)
class VerifyReport:
    ok: bool
    violations: tuple[str, ...] = ()

    def __post_init__(self) -> None:
        if self.ok and self.violations:
            raise ValueError("VerifyReport(ok=True) must not carry violations")


@dataclass(frozen=True)
class SolveResult:
    status: SolveStatus
    solver: str
    problem_digest: str
    solve_seconds: float
    objective: float | None = None
    bound: float | None = None
    solution: Any = None
    certificate: str | None = None      # honest vocabulary: CERT_* constants
    termination_reason: str | None = None  # "solver_proved" | "wall_budget" | "det_budget" | "algorithm_completed" | "agent_stopped"
    deterministic_time: float | None = None
    violations: tuple[str, ...] = ()    # populated only for INVALID_SOLUTION
    notes: dict[str, Any] = field(default_factory=dict)

    @property
    def proven(self) -> bool:
        return self.status in PROOF_STATUSES


def digest_problem(payload: dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


class Solver(Protocol):
    name: str

    def solve(self, problem: Any, budget: BudgetLedger) -> SolveResult:
        ...


Verifier = Callable[[Any, Any], VerifyReport]
