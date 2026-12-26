"""Optimind V2 — Autonomous Optimization Intelligence (P0 engine slice).

Public surface:
- PortfolioAgent: classify -> solve -> verify -> report closed loop
- problems registry: knapsack / assignment / jobshop with CP-SAT solvers,
  independent verifiers and exact brute-force oracles
- arena: fair multi-solver comparison under one shared budget
Status taxonomy is honest by construction (see base.SolveStatus).
"""

from .agent import PortfolioAgent
from .base import Budget, SolveResult, SolveStatus, VerifyReport
from .problems import detect_problem_type, run_oracle, run_solver, run_verifier

__all__ = [
    "PortfolioAgent",
    "Budget",
    "SolveResult",
    "SolveStatus",
    "VerifyReport",
    "detect_problem_type",
    "run_solver",
    "run_verifier",
    "run_oracle",
]
