"""V2.1 algorithm portfolio expansion (audit §3): every algorithm below is a
real implementation whose output must pass the SAME independent verifier —
no name-only entries, no canned results.

- Knapsack: exact DP (bounded cells), greedy-ratio, hill-climbing local search
- Assignment: Hungarian algorithm (exact, rectangular via dummy tasks, blocked
  cells via big-M with infeasibility detection)
- Job-Shop: SPT/LPT non-delay dispatching, adjacent-swap local search with
  wall-budget cap
"""

from __future__ import annotations

import time
from typing import Any

from .base import (
    CERT_EXACT_ALGORITHM,
    CERT_VERIFIED_FEASIBLE,
    BudgetLedger,
    SolveResult,
    SolveStatus,
    digest_problem,
)
from .problems.assignment import AssignmentProblem, _allowed_matrix
from .problems.jobshop import (
    JobShopProblem,
    Operation,
    _ops,
    earliest_schedule_from_sequences,
    _machine_sequences,
)
from .problems.knapsack import KnapsackProblem

# ---------------- knapsack: exact DP ----------------


def dp_knapsack(problem: KnapsackProblem, ledger: BudgetLedger) -> SolveResult:
    digest = digest_problem(problem.model_dump())
    t0 = time.monotonic()
    n = len(problem.items)
    cap = problem.capacity
    if n * (cap + 1) > 20_000_000:
        return SolveResult(
            status=SolveStatus.UNKNOWN, solver="dp", problem_digest=digest,
            solve_seconds=time.monotonic() - t0,
            termination_reason="size_limit",
            notes={"reason": f"n*(cap+1)={n * (cap + 1)} exceeds 2e7 cell cap"},
        )
    best = [0] * (cap + 1)
    choice: list[list[bool]] = [[False] * (cap + 1) for _ in range(n)]
    for i, it in enumerate(problem.items):
        w, v = it.weight, it.value
        for c in range(cap, w - 1, -1):
            cand = best[c - w] + v
            if cand > best[c]:
                best[c] = cand
                choice[i][c] = True
    # reconstruct
    c = max(range(cap + 1), key=lambda x: best[x])
    selected: list[str] = []
    for i in range(n - 1, -1, -1):
        if choice[i][c]:
            selected.append(problem.items[i].id)
            c -= problem.items[i].weight
    selected.reverse()
    return SolveResult(
        status=SolveStatus.OPTIMAL, solver="dp", problem_digest=digest,
        solve_seconds=time.monotonic() - t0, objective=float(best[
            max(range(cap + 1), key=lambda x: best[x])
        ]),
        solution={"selected": selected, "objective": best[max(range(cap + 1), key=lambda x: best[x])]},
        certificate=CERT_EXACT_ALGORITHM, termination_reason="algorithm_completed",
    )


# ---------------- knapsack: local search (hill climbing with swap moves) ----------------


def local_search_knapsack(problem: KnapsackProblem, ledger: BudgetLedger) -> SolveResult:
    digest = digest_problem(problem.model_dump())
    t0 = time.monotonic()
    by_id = {it.id: it for it in problem.items}
    # start from greedy ratio
    items = sorted(problem.items, key=lambda it: (-it.value / it.weight, it.weight))
    sel: set[str] = set()
    w = 0
    for it in items:
        if w + it.weight <= problem.capacity:
            sel.add(it.id)
            w += it.weight
    value = sum(by_id[i].value for i in sel)
    improved = True
    while improved and not ledger.exhausted():
        improved = False
        # try single insertions
        for it in problem.items:
            if it.id not in sel and w + it.weight <= problem.capacity:
                sel.add(it.id); w += it.weight; value += it.value
                improved = True
        # try 1-1 swaps (bounded scan)
        if not improved:
            outside = [it for it in problem.items if it.id not in sel]
            for it_out in list(sel):
                for it_in in outside:
                    if ledger.exhausted():
                        break
                    new_w = w - by_id[it_out].weight + it_in.weight
                    if new_w <= problem.capacity and it_in.value > by_id[it_out].value:
                        sel.remove(it_out); sel.add(it_in.id)
                        w = new_w; value += it_in.value - by_id[it_out].value
                        improved = True
                        outside = [x for x in problem.items if x.id not in sel]
                        break
                if improved:
                    break
    return SolveResult(
        status=SolveStatus.FEASIBLE, solver="local-search", problem_digest=digest,
        solve_seconds=time.monotonic() - t0, objective=float(value),
        solution={"selected": sorted(sel), "objective": value},
        certificate=CERT_VERIFIED_FEASIBLE,
        termination_reason="agent_stopped" if ledger.exhausted() else "local_optimum",
    )


# ---------------- assignment: Hungarian (exact) ----------------


def hungarian_assignment(problem: AssignmentProblem, ledger: BudgetLedger) -> SolveResult:
    """O(n^3) Hungarian on the square-padded matrix; dummy tasks absorb spare
    agents; blocked cells become big-M so a forced blocked pairing => infeasible."""
    digest = digest_problem(problem.model_dump())
    t0 = time.monotonic()
    if problem.agent_capacity != 1:
        return SolveResult(
            status=SolveStatus.UNKNOWN, solver="hungarian", problem_digest=digest,
            solve_seconds=0.0, termination_reason="unsupported_shape",
            notes={"reason": "hungarian implementation requires agent_capacity=1"},
        )
    na, nt = len(problem.agent_ids), len(problem.task_ids)
    allowed = _allowed_matrix(problem)
    size = max(na, nt)
    if size > 200:
        return SolveResult(status=SolveStatus.UNKNOWN, solver="hungarian", problem_digest=digest,
                           solve_seconds=time.monotonic() - t0, termination_reason="size_limit")
    big_m = sum(max(c, 0) for row in problem.costs for c in row) + 1
    # cost matrix size x size: rows=agents (size==na when nt<=na), cols=tasks+dummy tasks
    cost = [[0.0] * size for _ in range(size)]
    for a in range(na):
        for t in range(nt):
            cost[a][t] = float(problem.costs[a][t]) if allowed[a][t] else float(big_m * (size + 1))
    # dummy task columns (t >= nt): idle agents park here at cost 0.
    # Infeasibility proof: feasible assignments are a subset of perfect matchings;
    # if the min-cost perfect matching must use a blocked cell (cost >= big_m),
    # no feasible assignment can exist (its cost would be < big_m).

    assignment_cols = _hungarian(cost)  # assignment_cols[row] = col
    pairs, total = [], 0
    for a in range(na):
        t = assignment_cols[a]
        if t >= nt:
            continue  # idle agent — normal when nt < na
        if not allowed[a][t]:
            return SolveResult(status=SolveStatus.PROVEN_INFEASIBLE, solver="hungarian",
                               problem_digest=digest, solve_seconds=time.monotonic() - t0,
                               termination_reason="exhaustive_argument",
                               notes={"reason": "min-cost perfect matching forced through a blocked cell"})
        pairs.append({"agent": problem.agent_ids[a], "task": problem.task_ids[t]})
        total += problem.costs[a][t]
    return SolveResult(
        status=SolveStatus.OPTIMAL, solver="hungarian", problem_digest=digest,
        solve_seconds=time.monotonic() - t0, objective=float(total),
        solution={"assignments": pairs, "objective": total},
        certificate=CERT_EXACT_ALGORITHM, termination_reason="algorithm_completed",
        notes={"padding": f"{na}x{nt} -> {size}x{size} (dummy tasks/agents, big-M blocked cells)"},
    )


def _hungarian(cost: list[list[float]]) -> list[int]:
    """Classic O(n^3) JV-style Hungarian (potentials method). Returns col per row.
    Standard implementation (e-maxx style), 1-indexed internals stripped."""
    n = len(cost)
    INF = float("inf")
    u = [0.0] * (n + 1)
    v = [0.0] * (n + 1)
    p = [0] * (n + 1)  # p[j] = row matched to column j
    way = [0] * (n + 1)
    for i in range(1, n + 1):
        p[0] = i
        j0 = 0
        minv = [INF] * (n + 1)
        used = [False] * (n + 1)
        while True:
            used[j0] = True
            i0 = p[j0]
            delta = INF
            j1 = -1
            for j in range(1, n + 1):
                if not used[j]:
                    cur = cost[i0 - 1][j - 1] - u[i0] - v[j]
                    if cur < minv[j]:
                        minv[j] = cur
                        way[j] = j0
                    if minv[j] < delta:
                        delta = minv[j]
                        j1 = j
            for j in range(n + 1):
                if used[j]:
                    u[p[j]] += delta
                    v[j] -= delta
                else:
                    minv[j] -= delta
            j0 = j1
            if p[j0] == 0:
                break
        while j0:
            j1 = way[j0]
            p[j0] = p[j1]
            j0 = j1
    result = [0] * n
    for j in range(1, n + 1):
        if p[j]:
            result[p[j] - 1] = j - 1
    return result


# ---------------- jobshop: dispatching rules ----------------


def _dispatch_jobshop(problem: JobShopProblem, ledger: BudgetLedger, rule: str) -> SolveResult:
    """Non-delay schedule generation with SPT/LPT selection among ready ops."""
    digest = digest_problem(problem.model_dump())
    t0 = time.monotonic()
    op_index = {(j.id, op.id): (j.id, op) for j in problem.jobs for op in j.operations}
    job_next = {j.id: 0 for j in problem.jobs}
    job_ops = {j.id: j.operations for j in problem.jobs}
    job_end_prev = {j.id: 0 for j in problem.jobs}
    machine_ready = {m: 0 for m in problem.machines}
    schedule: list[dict[str, Any]] = []
    remaining_ops = sum(len(j.operations) for j in problem.jobs)
    while remaining_ops and not ledger.exhausted():
        # ready ops: job predecessor done
        ready = []
        for jid, idx in job_next.items():
            ops = job_ops[jid]
            if idx < len(ops):
                ready.append((jid, ops[idx]))
        if not ready:
            break
        # earliest feasible start for each ready op
        candidates = []
        for jid, op in ready:
            start = max(job_end_prev[jid], machine_ready[op.machine])
            candidates.append((start, op.duration, jid, op))
        min_start = min(c[0] for c in candidates)
        at_min = [c for c in candidates if c[0] == min_start]
        # tie-break by rule
        pick = min(at_min, key=lambda c: (c[1], c[2])) if rule == "spt" else max(at_min, key=lambda c: (c[1], c[2]))
        start, dur, jid, op = pick[0], pick[1], pick[2], pick[3]
        end = start + dur
        schedule.append({"op": op.id, "job": jid, "machine": op.machine, "start": start, "end": end})
        job_next[jid] += 1
        job_end_prev[jid] = end
        machine_ready[op.machine] = end
        remaining_ops -= 1
    if remaining_ops:
        return SolveResult(status=SolveStatus.UNKNOWN, solver=f"{rule}-dispatch", problem_digest=digest,
                           solve_seconds=time.monotonic() - t0, termination_reason="budget_exhausted_no_incumbent")
    mk = max(r["end"] for r in schedule)
    return SolveResult(
        status=SolveStatus.FEASIBLE, solver=f"{rule}-dispatch", problem_digest=digest,
        solve_seconds=time.monotonic() - t0, objective=float(mk),
        solution={"schedule": schedule, "makespan": mk},
        certificate=CERT_VERIFIED_FEASIBLE, termination_reason="algorithm_completed",
    )


def spt_dispatch(problem: JobShopProblem, ledger: BudgetLedger) -> SolveResult:
    return _dispatch_jobshop(problem, ledger, "spt")


def lpt_dispatch(problem: JobShopProblem, ledger: BudgetLedger) -> SolveResult:
    return _dispatch_jobshop(problem, ledger, "lpt")


# ---------------- jobshop: adjacent-swap local search ----------------


def local_search_jobshop(problem: JobShopProblem, ledger: BudgetLedger) -> SolveResult:
    """First-improvement adjacent-swap local search over machine sequences,
    starting from SPT dispatch. Wall-budget-capped."""
    digest = digest_problem(problem.model_dump())
    t0 = time.monotonic()
    seed = spt_dispatch(problem, ledger)
    if seed.solution is None:
        return seed
    schedule = seed.solution["schedule"]
    makespan = max(r["end"] for r in schedule)

    def evaluate(seq: dict[str, list[Operation]]) -> list[dict[str, Any]] | None:
        return earliest_schedule_from_sequences(problem, seq)

    improved = True
    while improved and not ledger.exhausted():
        improved = False
        seq = _machine_sequences(problem, schedule)
        for m, ops_seq in seq.items():
            for i in range(len(ops_seq) - 1):
                if ledger.exhausted():
                    break
                cand = {k: list(v) for k, v in seq.items()}
                cand[m][i], cand[m][i + 1] = cand[m][i + 1], cand[m][i]
                sched = evaluate(cand)
                if sched is None:
                    continue
                mk = max(r["end"] for r in sched)
                if mk < makespan:
                    schedule, makespan = sched, mk
                    improved = True
                    break
            if improved:
                break
    return SolveResult(
        status=SolveStatus.FEASIBLE, solver="local-search-swap", problem_digest=digest,
        solve_seconds=time.monotonic() - t0, objective=float(makespan),
        solution={"schedule": schedule, "makespan": makespan},
        certificate=CERT_VERIFIED_FEASIBLE,
        termination_reason="agent_stopped" if ledger.exhausted() else "local_optimum",
        notes={"start": "spt-dispatch seed"},
    )
