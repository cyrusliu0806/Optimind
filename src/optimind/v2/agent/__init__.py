"""V2.1 agents: three explicit strategies with real decision traces.

- FixedSingleAgent:  one solver, no portfolio (baseline A in experiments).
- FixedPortfolioAgent: fixed algorithm order under ONE shared budget (baseline B),
  also the V2.0 PortfolioAgent behaviour.
- AdaptiveAgent:  deterministic feature-driven policy (baseline C) — chooses
  algorithms from instance features and feedback, reallocates remaining budget,
  and stops on proof/budget/no-improvement. NOT an LLM system; no autonomy claims.

All incumbents pass the same independent verifier; LLM hooks remain explicit
non-networking stubs (certification never comes from an LLM).
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any, Callable

from ..algorithms import (
    dp_knapsack,
    hungarian_assignment,
    local_search_jobshop,
    local_search_knapsack,
    lpt_dispatch,
    spt_dispatch,
)
from ..arena import run_arena
from ..base import (
    CERT_ORACLE_CONFIRMED,
    Budget,
    BudgetLedger,
    SolveResult,
    SolveStatus,
    VerifyReport,
    digest_problem,
)
from ..problems import detect_problem_type, get_problem_class, run_oracle, run_verifier
from ..problems.assignment import AssignmentProblem
from ..problems.jobshop import JobShopProblem
from ..problems.knapsack import KnapsackProblem

SENSE_BY_TYPE = {"knapsack": "max", "assignment": "min", "jobshop": "min"}


# ---------------- LLM hooks (explicit stubs, no network) ----------------


def llm_understand(payload: dict[str, Any]) -> dict[str, Any] | None:
    """Stub: future LLM problem-understanding hook. Returns None in V2.1."""
    return None


def llm_diagnose(result: SolveResult, verify: VerifyReport) -> dict[str, Any] | None:
    """Stub: future LLM failure-diagnosis hook. Returns None in V2.1."""
    return None


# ---------------- greedy knapsack (constructive seed) ----------------


@dataclass(frozen=True)
class GreedyKnapsackSolver:
    name: str = "greedy-ratio"

    def solve(self, problem: KnapsackProblem, ledger: BudgetLedger | None = None) -> SolveResult:
        t0 = time.monotonic()
        items = sorted(problem.items, key=lambda it: (-it.value / it.weight, it.weight))
        selected, w, v = [], 0, 0
        for it in items:
            if w + it.weight <= problem.capacity:
                selected.append(it.id)
                w += it.weight
                v += it.value
        return SolveResult(
            status=SolveStatus.FEASIBLE, solver=self.name,
            problem_digest=digest_problem(problem.model_dump()),
            solve_seconds=time.monotonic() - t0, objective=float(v),
            solution={"selected": selected, "objective": v},
            certificate="INDEPENDENT_VERIFIER_FEASIBILITY", termination_reason="algorithm_completed",
        )


# ---------------- feature extraction ----------------


def extract_features(ptype: str, problem: Any) -> dict[str, Any]:
    """Deterministic instance features used by the adaptive policy."""
    f: dict[str, Any] = {"problem_type": ptype}
    if ptype == "knapsack":
        assert isinstance(problem, KnapsackProblem)
        f["n_items"] = len(problem.items)
        f["capacity"] = problem.capacity
        f["total_weight"] = sum(it.weight for it in problem.items)
        f["capacity_ratio"] = round(problem.capacity / max(f["total_weight"], 1), 3)
        f["dp_cells"] = len(problem.items) * (problem.capacity + 1)
    elif ptype == "assignment":
        assert isinstance(problem, AssignmentProblem)
        na, nt = len(problem.agent_ids), len(problem.task_ids)
        f["n_agents"], f["n_tasks"] = na, nt
        allowed_ratio = (
            sum(1 for row in (problem.allowed or [[True] * nt for _ in problem.agent_ids]) for x in row if x)
            / (na * nt)
        )
        f["allowed_ratio"] = round(allowed_ratio, 3)
        f["agent_capacity"] = problem.agent_capacity
        f["cost_range"] = [
            min(min(r) for r in problem.costs),
            max(max(r) for r in problem.costs),
        ]
    elif ptype == "jobshop":
        assert isinstance(problem, JobShopProblem)
        ops = [(j.id, op) for j in problem.jobs for op in j.operations]
        f["n_jobs"] = len(problem.jobs)
        f["n_machines"] = len(problem.machines)
        f["n_ops"] = len(ops)
        per_m = [sum(1 for _, op in ops if op.machine == m) for m in problem.machines]
        f["machine_load_min"] = min(per_m) if per_m else 0
        f["machine_load_max"] = max(per_m) if per_m else 0
        f["total_duration"] = sum(op.duration for _, op in ops)
    return f


# ---------------- solver registry per problem type ----------------


def _cpsat(ptype: str) -> Callable[[Any, BudgetLedger], SolveResult]:
    from ..problems import _dispatch

    return lambda prob, led: _dispatch(ptype, "solve")(prob, led)


def algorithm_candidates(ptype: str) -> list[tuple[str, Callable[[Any, BudgetLedger], SolveResult]]]:
    cpsat = _cpsat(ptype)
    if ptype == "knapsack":
        greedy = GreedyKnapsackSolver()
        return [("cp-sat", cpsat), ("greedy-ratio", greedy.solve), ("dp-exact", dp_knapsack), ("local-search", local_search_knapsack)]
    if ptype == "assignment":
        return [("cp-sat", cpsat), ("hungarian", hungarian_assignment)]
    if ptype == "jobshop":
        return [("cp-sat", cpsat), ("spt-dispatch", spt_dispatch), ("lpt-dispatch", lpt_dispatch), ("local-search-swap", local_search_jobshop)]
    raise KeyError(ptype)


# ---------------- agents ----------------


@dataclass
class AgentTrace:
    steps: list[dict[str, Any]] = field(default_factory=list)

    def add(self, **kw: Any) -> None:
        self.steps.append(kw)


@dataclass(frozen=True)
class FixedSingleAgent:
    """Baseline A: CP-SAT only, whole budget."""

    budget: Budget

    def run(self, payload: dict[str, Any]) -> dict[str, Any]:
        ptype = detect_problem_type(payload)
        problem = get_problem_class(ptype)(**payload)
        candidates = [("cp-sat", _cpsat(ptype))]
        arena = run_arena(
            ptype, problem, lambda p, s: run_verifier(ptype, payload, s),
            candidates, self.budget, sense=SENSE_BY_TYPE[ptype],
        )
        report = arena.to_dict()
        report["strategy"] = "fixed-single"
        report["problem_digest"] = digest_problem(payload)
        report["trace"] = [{"step": "classify", "problem_type": ptype}, {"step": "solve", "solver": "cp-sat", "budget_share": 1.0}]
        return report


@dataclass(frozen=True)
class FixedPortfolioAgent:
    """Baseline B: fixed algorithm order under one shared budget."""

    budget: Budget

    def run(self, payload: dict[str, Any]) -> dict[str, Any]:
        ptype = detect_problem_type(payload)
        problem = get_problem_class(ptype)(**payload)
        candidates = algorithm_candidates(ptype)
        arena = run_arena(
            ptype, problem, lambda p, s: run_verifier(ptype, payload, s),
            candidates, self.budget, sense=SENSE_BY_TYPE[ptype],
        )
        report = arena.to_dict()
        report["strategy"] = "fixed-portfolio"
        report["problem_digest"] = digest_problem(payload)
        report["trace"] = [
            {"step": "classify", "problem_type": ptype},
            {"step": "run_portfolio", "solvers": [n for n, _ in candidates], "budget_share": 1.0},
        ]
        return report


# keep the V2.0 export name working
PortfolioAgent = FixedPortfolioAgent


@dataclass(frozen=True)
class AdaptiveAgent:
    """Deterministic feature-driven policy (V2.1 §4). Decision rules:

    knapsack:   DP if dp_cells small (exact, cheap) -> else CP-SAT; greedy seed
                first when capacity_ratio high (fast incumbent); local search
                only if still unproven and budget remains.
    assignment: Hungarian exact (capacity=1, n<=200) -> else CP-SAT.
    jobshop:    SPT seed -> CP-SAT remaining budget -> local search if unproven.
    """

    budget: Budget
    max_steps: int = 4  # agent iteration budget

    def run(self, payload: dict[str, Any]) -> dict[str, Any]:
        trace = AgentTrace()
        hint = llm_understand(payload)
        ptype = detect_problem_type(payload)
        problem = get_problem_class(ptype)(**payload)
        digest = digest_problem(payload)
        features = extract_features(ptype, problem)
        trace.add(step="classify", problem_type=ptype, llm_hint=bool(hint))
        trace.add(step="features", **features)

        ledger = self.budget.opened()
        verifier = lambda p, s: run_verifier(ptype, payload, s)  # noqa: E731
        sense = SENSE_BY_TYPE[ptype]
        best: SolveResult | None = None
        plan = self._plan(ptype, features)
        stop_reason = None
        used_steps = 0

        for name, fn, reason, share in plan:
            if used_steps >= self.max_steps:
                stop_reason = "agent_step_budget"
                break
            if ledger.exhausted():
                stop_reason = "budget_exhausted"
                break
            if best is not None and best.status in (SolveStatus.OPTIMAL, SolveStatus.PROVEN_INFEASIBLE):
                stop_reason = "proven"
                break
            used_steps += 1
            # real budget slicing (V2.1 §1.1): each step gets its declared share
            # of the REMAINING wall budget — a step can never eat the whole budget.
            # 审计 Medium 修复：确定性预算按份额传导到切片（此前 det 账本在
            # adaptive 路径恒 0，det_budget 终止不可达）。
            # Audit Medium fix: deterministic budget propagates into slices
            # proportionally (the det ledger used to stay at 0 on this path).
            share_remaining = ledger.remaining_wall()
            det_rem = ledger.remaining_det()
            slice_budget = Budget(
                max_wall_seconds=max(0.05, share_remaining * share),
                max_deterministic_units=(det_rem * share) if det_rem is not None else None,
            )
            slice_ledger = slice_budget.opened()
            result = fn(problem, slice_ledger)
            verify = verifier(problem, result.solution) if result.solution is not None else VerifyReport(
                ok=result.status in (SolveStatus.PROVEN_INFEASIBLE, SolveStatus.TIMEOUT, SolveStatus.UNKNOWN)
            )
            if result.solution is not None and not verify.ok:
                result = SolveResult(
                    status=SolveStatus.INVALID_SOLUTION, solver=result.solver,
                    problem_digest=result.problem_digest, solve_seconds=result.solve_seconds,
                    objective=None, violations=verify.violations,
                )
            improved = best is None or result.objective is None or best.objective is None or (
                (result.objective > best.objective) if sense == "max" else (result.objective < best.objective)
            )
            if result.objective is not None and (best is None or best.objective is None or improved):
                if result.status != SolveStatus.INVALID_SOLUTION:
                    best = result
            trace.add(
                step="solve", solver=name, reason=reason, budget_share=share,
                slice_seconds=round(max(0.05, share_remaining * share), 4),
                status=result.status.value, objective=result.objective,
                solve_seconds=round(result.solve_seconds, 4),
                termination_reason=result.termination_reason,
                valid=verify.ok, improved=bool(improved),
                det_used=round(ledger.det_used, 6), wall_elapsed=round(ledger.elapsed(), 4),
            )
            if not verify.ok:
                diag = llm_diagnose(result, verify)
                trace.add(step="diagnose", solver=name, llm=bool(diag), violations=result.violations)
            # early stop: proven or no improvement possible via remaining plan
            if result.status in (SolveStatus.OPTIMAL, SolveStatus.PROVEN_INFEASIBLE):
                stop_reason = "proven"
                break
        else:
            stop_reason = stop_reason or "plan_completed"

        # oracle confirmation tier for small instances (audit S-1)
        # 审计 Medium 修复：oracle 与 claimed-OPTIMAL 不一致时显式留痕并降级证书，
        # 绝不静默吞掉（一致性矛盾与 arena 同等对待）。
        # Audit Medium fix: oracle/claimed-OPTIMAL disagreements are recorded
        # explicitly and downgrade the certificate — never swallowed silently.
        certificate_note = None
        if best is not None and best.status == SolveStatus.OPTIMAL and best.objective is not None:
            try:
                orc = run_oracle(ptype, payload)
                orc_obj = orc.get("objective", orc.get("makespan"))
                if orc_obj is not None and abs(float(orc_obj) - float(best.objective)) < 1e-6:
                    certificate_note = CERT_ORACLE_CONFIRMED
                    trace.add(step="oracle_confirm", objective=orc_obj, confirmed=True)
                elif orc_obj is not None:
                    trace.add(
                        step="oracle_confirm", confirmed=False,
                        claimed_objective=best.objective, oracle_objective=orc_obj,
                        violation="claimed OPTIMAL contradicts exact oracle — certificate downgraded",
                    )
                    certificate_note = "ORACLE_CONTRADICTION_DOWNGRADED"
            except (ValueError, KeyError):
                trace.add(step="oracle_confirm", confirmed=False, reason="instance too large for oracle")

        entries = []
        if best is not None:
            entries = [{
                "solver": best.solver, "status": best.status.value,
                "objective": best.objective, "bound": best.bound,
                "gap": None, "solve_seconds": round(best.solve_seconds, 4),
                "termination_reason": best.termination_reason,
                "deterministic_time": best.deterministic_time,
                "certificate": certificate_note or best.certificate,
                "valid": True, "violations": [], "solution": best.solution,
                "allocated_budget_seconds": None,
            }]
        return {
            "problem_type": ptype,
            "mode": "portfolio",
            "strategy": "adaptive",
            "entries": entries,
            "best": {"solver": best.solver, "objective": best.objective} if best else None,
            "consistency_violations": [],
            "total_seconds": round(ledger.elapsed(), 4),
            "stop_reason": stop_reason,
            "problem_digest": digest,
            "trace": trace.steps,
            "features": features,
        }

    def _plan(
        self, ptype: str, f: dict[str, Any]
    ) -> list[tuple[str, Callable[[Any, BudgetLedger], SolveResult], str, float]]:
        """(name, solver, reason, expected_budget_share) — deterministic."""
        plan: list[tuple[str, Callable[[Any, BudgetLedger], SolveResult], str, float]] = []
        cpsat = _cpsat(ptype)
        if ptype == "knapsack":
            greedy = GreedyKnapsackSolver()
            dp_cells = f.get("dp_cells", 10**9)
            if f.get("capacity_ratio", 0) > 0.7:
                plan.append(("greedy-ratio", greedy.solve, "fast incumbent: high capacity ratio", 0.1))
            if dp_cells <= 2_000_000:
                plan.append(("dp-exact", dp_knapsack, "instance small enough for exact DP", 0.4))
            else:
                plan.append(("cp-sat", cpsat, "large instance: CP-SAT search", 0.6))
            plan.append(("local-search", local_search_knapsack, "improve if still unproven", 0.2))
        elif ptype == "assignment":
            if f.get("agent_capacity") == 1 and max(f["n_agents"], f["n_tasks"]) <= 200:
                plan.append(("hungarian", hungarian_assignment, "exact O(n^3) applicable", 0.5))
            plan.append(("cp-sat", cpsat, "fallback / cross-check exact result", 0.5))
        elif ptype == "jobshop":
            plan.append(("spt-dispatch", spt_dispatch, "fast feasible seed", 0.1))
            plan.append(("cp-sat", cpsat, "main search effort", 0.6))
            plan.append(("local-search-swap", local_search_jobshop, "improve if still unproven", 0.2))
        return plan
