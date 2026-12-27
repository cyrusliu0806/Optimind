"""Maximal Covering Location Problem (MCLP): schema, CP-SAT solver, independent verifier, exact oracle."""

from __future__ import annotations

from itertools import combinations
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

PROBLEM_TYPE = "mclp"


class DemandNode(BaseModel):
    id: str = Field(min_length=1)
    weight: float = Field(gt=0)


class FacilitySite(BaseModel):
    id: str = Field(min_length=1)
    cost: float = Field(default=1.0, gt=0)
    covers: list[str] = Field(default_factory=list)


class MCLPProblem(BaseModel):
    demand_nodes: list[DemandNode] = Field(min_length=1, max_length=1000)
    facilities: list[FacilitySite] = Field(min_length=1, max_length=200)
    budget: float = Field(gt=0)

    @model_validator(mode="after")
    def _validate_refs(self) -> "MCLPProblem":
        dids = [d.id for d in self.demand_nodes]
        fids = [f.id for f in self.facilities]
        if len(set(dids)) != len(dids):
            raise ValueError("demand_nodes ids must be unique")
        if len(set(fids)) != len(fids):
            raise ValueError("facilities ids must be unique")
        dset = set(dids)
        for f in self.facilities:
            for cid in f.covers:
                if cid not in dset:
                    raise ValueError(f"facility {f.id} covers unknown demand node {cid!r}")
        return self


def solve_mclp(problem: MCLPProblem, ledger: BudgetLedger) -> SolveResult:
    digest = digest_problem(problem.model_dump())
    scale = 100
    model = cp_model.CpModel()
    xs = {f.id: model.NewBoolVar(f"x_{f.id}") for f in problem.facilities}
    ys = {d.id: model.NewBoolVar(f"y_{d.id}") for d in problem.demand_nodes}

    cover_by: dict[str, list[str]] = {d.id: [] for d in problem.demand_nodes}
    for f in problem.facilities:
        for did in set(f.covers):
            cover_by[did].append(f.id)

    for did, fids in cover_by.items():
        if fids:
            model.Add(ys[did] <= sum(xs[fid] for fid in fids))
        else:
            model.Add(ys[did] == 0)

    model.Add(sum(int(round(f.cost * scale)) * xs[f.id] for f in problem.facilities) <= int(round(problem.budget * scale)))
    model.Maximize(sum(int(round(d.weight * scale)) * ys[d.id] for d in problem.demand_nodes))

    def extract(solver: cp_model.CpSolver) -> dict[str, Any]:
        selected = [f.id for f in problem.facilities if solver.Value(xs[f.id])]
        covered_set = {did for f in problem.facilities if f.id in selected for did in f.covers}
        cov_w = round(sum(d.weight for d in problem.demand_nodes if d.id in covered_set), 4)
        return {"selected_facilities": selected, "covered_nodes": sorted(covered_set), "objective": cov_w}

    outcome, extras = run_cpsat(model, ledger, extractor=extract)
    has_inc = outcome.status in (SolveStatus.OPTIMAL, SolveStatus.FEASIBLE)
    sol = extras["solution_payload"] if has_inc else None
    obj = sol["objective"] if sol else None
    return SolveResult(
        status=outcome.status,
        solver="cp-sat",
        problem_digest=digest,
        solve_seconds=extras["wall_seconds"],
        objective=obj,
        bound=(outcome.bound / scale) if outcome.bound is not None else None,
        solution=sol,
        certificate=CERT_SOLVER_REPORTED if outcome.status == SolveStatus.OPTIMAL else (CERT_VERIFIED_FEASIBLE if has_inc else None),
        termination_reason=outcome.termination_reason,
        deterministic_time=extras["deterministic_time"],
    )


def verify_mclp(problem: MCLPProblem, solution: dict[str, Any]) -> VerifyReport:
    if not isinstance(solution, dict) or "selected_facilities" not in solution:
        return VerifyReport(False, ("solution must be a dict with key 'selected_facilities'",))
    sel = solution["selected_facilities"]
    if not isinstance(sel, list):
        return VerifyReport(False, ("'selected_facilities' must be a list",))
    if len(set(sel)) != len(sel):
        return VerifyReport(False, ("duplicate facilities selected",))
    fmap = {f.id: f for f in problem.facilities}
    unknown = sorted(set(sel) - set(fmap))
    if unknown:
        return VerifyReport(False, (f"unknown facilities: {unknown[:5]}",))
    violations: list[str] = []
    cost = sum(fmap[fid].cost for fid in sel)
    if cost > problem.budget + 1e-9:
        violations.append(f"total cost {cost:.4f} exceeds budget {problem.budget:.4f}")
    covered = {did for fid in sel for did in fmap[fid].covers}
    recomputed = round(sum(d.weight for d in problem.demand_nodes if d.id in covered), 4)
    claimed = solution.get("objective")
    if claimed is not None and abs(float(claimed) - recomputed) > 1e-3:
        violations.append(f"claimed objective {claimed} != recomputed {recomputed}")
    return VerifyReport(not violations, tuple(violations))


def oracle_mclp(problem: MCLPProblem) -> dict[str, Any]:
    if len(problem.facilities) > 18:
        raise ValueError(f"mclp oracle supports <=18 facilities, got {len(problem.facilities)}")
    best_w = -1.0
    best_sel: list[str] = []
    dmap = {d.id: d.weight for d in problem.demand_nodes}
    for r in range(len(problem.facilities) + 1):
        for combo in combinations(problem.facilities, r):
            if sum(f.cost for f in combo) > problem.budget + 1e-9:
                continue
            cov = {did for f in combo for did in f.covers}
            w = sum(dmap[did] for did in cov)
            if w > best_w + 1e-9:
                best_w = w
                best_sel = [f.id for f in combo]
    return {"status": "OPTIMAL", "objective": round(best_w, 4), "selected_facilities": best_sel}
