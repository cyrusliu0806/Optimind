"""Problem registry: type detection + solver/verifier/oracle dispatch."""

from __future__ import annotations

from typing import Any, Callable

from ..base import BudgetLedger, SolveResult, VerifyReport
from .assignment import (
    AssignmentProblem,
    PROBLEM_TYPE as ASSIGNMENT,
    oracle_assignment,
    solve_assignment,
    verify_assignment,
)
from .jobshop import (
    JobShopProblem,
    PROBLEM_TYPE as JOBSHOP,
    oracle_jobshop,
    solve_jobshop,
    verify_jobshop,
)
from .knapsack import (
    KnapsackProblem,
    PROBLEM_TYPE as KNAPSACK,
    oracle_knapsack,
    solve_knapsack,
    verify_knapsack,
)
from .mclp import (
    MCLPProblem,
    PROBLEM_TYPE as MCLP,
    oracle_mclp,
    solve_mclp,
    verify_mclp,
)

__all__ = [
    "AssignmentProblem",
    "JobShopProblem",
    "KnapsackProblem",
    "MCLPProblem",
    "PROBLEM_TYPES",
    "detect_problem_type",
    "get_problem_class",
    "run_solver",
    "run_verifier",
    "run_oracle",
]

PROBLEM_TYPES = {
    KNAPSACK: KnapsackProblem,
    ASSIGNMENT: AssignmentProblem,
    JOBSHOP: JobShopProblem,
    MCLP: MCLPProblem,
}


def detect_problem_type(payload: dict[str, Any]) -> str:
    """Rule-based classification on schema shape (no LLM involved)."""
    if not isinstance(payload, dict):
        raise ValueError("problem payload must be a dict")
    keys = set(payload)
    if {"items", "capacity"} <= keys:
        return KNAPSACK
    if {"agent_ids", "task_ids", "costs"} <= keys:
        return ASSIGNMENT
    if {"machines", "jobs"} <= keys and all(
        "operations" in j for j in payload.get("jobs", []) if isinstance(j, dict)
    ):
        return JOBSHOP
    if {"demand_nodes", "facilities", "budget"} <= keys:
        return MCLP
    raise ValueError(f"unrecognized problem schema; keys={sorted(keys)}")


def get_problem_class(ptype: str) -> type:
    if ptype not in PROBLEM_TYPES:
        raise KeyError(ptype)
    return PROBLEM_TYPES[ptype]


def _dispatch(ptype: str, kind: str) -> Callable:
    table = {
        KNAPSACK: {"solve": solve_knapsack, "verify": verify_knapsack, "oracle": oracle_knapsack},
        ASSIGNMENT: {"solve": solve_assignment, "verify": verify_assignment, "oracle": oracle_assignment},
        JOBSHOP: {"solve": solve_jobshop, "verify": verify_jobshop, "oracle": oracle_jobshop},
        MCLP: {"solve": solve_mclp, "verify": verify_mclp, "oracle": oracle_mclp},
    }
    return table[ptype][kind]


def run_solver(ptype: str, payload: dict[str, Any], ledger: BudgetLedger) -> tuple[Any, SolveResult]:
    problem = get_problem_class(ptype)(**payload)
    result = _dispatch(ptype, "solve")(problem, ledger)
    return problem, result


def run_verifier(ptype: str, payload: dict[str, Any], solution: Any) -> VerifyReport:
    problem = get_problem_class(ptype)(**payload)
    return _dispatch(ptype, "verify")(problem, solution)


def run_oracle(ptype: str, payload: dict[str, Any]) -> dict[str, Any]:
    problem = get_problem_class(ptype)(**payload)
    return _dispatch(ptype, "oracle")(problem)
