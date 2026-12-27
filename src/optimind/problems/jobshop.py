"""Job-Shop Scheduling (makespan): schema, CP-SAT solver, independent verifier, enumeration oracle."""

from __future__ import annotations

from itertools import permutations, product
from typing import Any

from ortools.sat.python import cp_model
from pydantic import BaseModel, Field, field_validator, model_validator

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

PROBLEM_TYPE = "jobshop"


class Operation(BaseModel):
    id: str = Field(min_length=1)
    machine: str = Field(min_length=1)
    duration: int = Field(gt=0)


class Job(BaseModel):
    id: str = Field(min_length=1)
    operations: list[Operation] = Field(min_length=1)


class JobShopProblem(BaseModel):
    machines: list[str] = Field(min_length=1, max_length=20)
    jobs: list[Job] = Field(min_length=1, max_length=50)

    @field_validator("machines")
    @classmethod
    def _unique_machines(cls, v: list[str]) -> list[str]:
        if len(set(v)) != len(v):
            raise ValueError("machine ids must be unique")
        return v

    @model_validator(mode="after")
    def _shape(self) -> "JobShopProblem":
        job_ids = [j.id for j in self.jobs]
        if len(set(job_ids)) != len(job_ids):
            raise ValueError("job ids must be unique")
        op_ids = [op.id for j in self.jobs for op in j.operations]
        if len(set(op_ids)) != len(op_ids):
            raise ValueError("operation ids must be unique globally")
        machine_set = set(self.machines)
        for job in self.jobs:
            for o in job.operations:
                if o.machine not in machine_set:
                    raise ValueError(f"operation {o.id} references unknown machine {o.machine!r}")
        return self


def _ops(problem: JobShopProblem) -> list[tuple[str, Operation]]:
    return [(job.id, op) for job in problem.jobs for op in job.operations]


def _mwr_warm_start(problem: JobShopProblem) -> dict[str, int]:
    """Giffler-Thompson Most-Work-Remaining (MWR) active schedule seed (<1% budget)."""
    remaining_work: dict[str, int] = {}
    for job in problem.jobs:
        acc = 0
        for op in reversed(job.operations):
            acc += op.duration
            remaining_work[op.id] = acc
    next_idx = {j.id: 0 for j in problem.jobs}
    job_ready = {j.id: 0 for j in problem.jobs}
    machine_ready = {m: 0 for m in problem.machines}
    total_ops = sum(len(j.operations) for j in problem.jobs)
    starts: dict[str, int] = {}

    for _ in range(total_ops):
        avail: list[tuple[int, int, int, str, Operation]] = []
        for j in problem.jobs:
            k = next_idx[j.id]
            if k < len(j.operations):
                op = j.operations[k]
                es = max(job_ready[j.id], machine_ready[op.machine])
                ef = es + op.duration
                avail.append((ef, -remaining_work[op.id], es, j.id, op))
        if not avail:
            break
        min_ef = min(a[0] for a in avail)
        conflict_m = next(a[4].machine for a in avail if a[0] == min_ef)
        cand = [a for a in avail if a[4].machine == conflict_m and a[2] < min_ef]
        _, _, es, jid, op = min(cand, key=lambda a: (a[1], a[2], a[4].id))
        starts[op.id] = es
        job_ready[jid] = es + op.duration
        machine_ready[op.machine] = es + op.duration
        next_idx[jid] += 1
    return starts


# ---------------- solver ----------------


def solve_jobshop(problem: JobShopProblem, ledger: BudgetLedger) -> SolveResult:
    digest = digest_problem(problem.model_dump())
    model = cp_model.CpModel()
    horizon = sum(op.duration for _, op in _ops(problem))  # safe upper bound
    starts: dict[str, cp_model.IntVar] = {}
    ends: dict[str, cp_model.IntVar] = {}
    intervals: dict[str, cp_model.IntervalVar] = {}
    for _, op in _ops(problem):
        s = model.NewIntVar(0, horizon, f"s_{op.id}")
        e = model.NewIntVar(0, horizon, f"e_{op.id}")
        starts[op.id] = s
        ends[op.id] = e
        intervals[op.id] = model.NewIntervalVar(s, op.duration, e, f"iv_{op.id}")

    for job in problem.jobs:
        for prev, nxt in zip(job.operations, job.operations[1:]):
            model.Add(starts[nxt.id] >= ends[prev.id])

    for m in problem.machines:
        model.AddNoOverlap([intervals[op.id] for _, op in _ops(problem) if op.machine == m])

    # Warm-start CP-SAT with Giffler-Thompson MWR active schedule
    hint_starts = _mwr_warm_start(problem)
    if hint_starts:
        for _, op in _ops(problem):
            if op.id in hint_starts:
                model.AddHint(starts[op.id], hint_starts[op.id])
                model.AddHint(ends[op.id], hint_starts[op.id] + op.duration)

    makespan = model.NewIntVar(0, horizon, "makespan")
    model.AddMaxEquality(makespan, [ends[op.id] for _, op in _ops(problem)])
    model.Minimize(makespan)

    def extract(solver: cp_model.CpSolver) -> dict[str, Any]:
        sched = [
            {
                "op": op.id,
                "job": job_id,
                "machine": op.machine,
                "start": int(solver.Value(starts[op.id])),
                "end": int(solver.Value(ends[op.id])),
            }
            for job_id, op in _ops(problem)
        ]
        return {"schedule": sched, "makespan": int(solver.Value(makespan))}

    outcome, extras = run_cpsat(model, ledger, extractor=extract)
    has_incumbent = outcome.status in (SolveStatus.OPTIMAL, SolveStatus.FEASIBLE)
    solution = extras["solution_payload"] if has_incumbent else None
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
        notes={"branches": extras["branches"], "conflicts": extras["conflicts"]},
    )


# ---------------- verifier ----------------


def verify_jobshop(problem: JobShopProblem, solution: dict[str, Any]) -> VerifyReport:
    if not isinstance(solution, dict) or "schedule" not in solution:
        return VerifyReport(False, ("solution must be a dict with key 'schedule'",))
    sched = solution["schedule"]
    if not isinstance(sched, list):
        return VerifyReport(False, ("'schedule' must be a list",))
    v: list[str] = []
    expected_ops = {op.id: (job.id, op) for job in problem.jobs for op in job.operations}
    seen: dict[str, dict[str, Any]] = {}
    for row in sched:
        if not isinstance(row, dict) or not {"op", "machine", "start", "end"} <= set(row):
            v.append("malformed schedule row")
            continue
        oid = row["op"]
        if oid not in expected_ops:
            v.append(f"unknown operation {oid!r}")
            continue
        if oid in seen:
            v.append(f"operation {oid} scheduled more than once")
            continue
        seen[oid] = row
    missing = set(expected_ops) - set(seen)
    if missing:
        v.append(f"unscheduled operations: {sorted(missing)[:5]}")
    if v:
        return VerifyReport(False, tuple(v))

    for oid, row in seen.items():
        _, op = expected_ops[oid]
        if row["machine"] != op.machine:
            v.append(f"operation {oid} on machine {row['machine']!r}, expected {op.machine!r}")
        dur = int(row["end"]) - int(row["start"])
        if dur != op.duration:
            v.append(f"operation {oid} duration {dur} != declared {op.duration}")
        if int(row["start"]) < 0:
            v.append(f"operation {oid} starts before time 0")

    for job in problem.jobs:
        for prev, nxt in zip(job.operations, job.operations[1:]):
            if int(seen[nxt.id]["start"]) < int(seen[prev.id]["end"]):
                v.append(f"job {job.id}: precedence violated {prev.id}->{nxt.id}")

    by_machine: dict[str, list[dict[str, Any]]] = {}
    for oid, row in seen.items():
        _, op = expected_ops[oid]
        by_machine.setdefault(op.machine, []).append(row)
    for m, rows in by_machine.items():
        rows = sorted(rows, key=lambda r: int(r["start"]))
        for a, b in zip(rows, rows[1:]):
            if int(b["start"]) < int(a["end"]):
                v.append(f"machine {m}: overlap between {a['op']} and {b['op']}")

    recomputed = max(int(row["end"]) for row in seen.values())
    claimed = solution.get("makespan")
    if claimed is not None and int(claimed) != recomputed:
        v.append(f"claimed makespan {claimed} != recomputed {recomputed}")
    return VerifyReport(not v, tuple(v))


# ---------------- shared earliest-start evaluation (used by oracle + local search) ----------------


def earliest_schedule_from_sequences(
    problem: JobShopProblem, seq: dict[str, list[Operation]]
) -> list[dict[str, Any]] | None:
    """Earliest-start schedule for fixed per-machine operation sequences.

    Returns schedule rows or None if the sequence set deadlocks (cycle).
    """
    ops = _ops(problem)
    end_at: dict[str, int] = {}
    machine_ready = {m: 0 for m in problem.machines}
    sched: list[dict[str, Any]] = []
    pending = {op.id: (job_id, op) for job_id, op in ops}
    progress = True
    while pending and progress:
        progress = False
        for job_id, op in list(pending.values()):
            ready_time = _job_predecessor_end(problem, job_id, op.id, end_at)
            if ready_time is None:
                continue
            ml = seq[op.machine]
            idx = next((k for k, o in enumerate(ml) if o.id == op.id), None)
            if idx is None or any(o.id in pending for o in ml[:idx]):
                continue
            start = max(ready_time, machine_ready[op.machine])
            end = start + op.duration
            end_at[op.id] = end
            machine_ready[op.machine] = end
            sched.append({"op": op.id, "job": job_id, "machine": op.machine, "start": start, "end": end})
            del pending[op.id]
            progress = True
    if pending:
        return None  # sequence-induced cycle
    return sched


def _machine_sequences(problem: JobShopProblem, schedule: list[dict[str, Any]]) -> dict[str, list[Operation]]:
    """Derive per-machine operation order from an existing schedule."""
    op_by_id = {op.id: (job_id, op) for job_id, op in _ops(problem)}
    seq: dict[str, list[tuple[int, Operation]]] = {}
    for row in schedule:
        _, op = op_by_id[row["op"]]
        seq.setdefault(op.machine, []).append((int(row["start"]), op))
    return {m: [op for _, op in sorted(rows, key=lambda t: (t[0], t[1].id))] for m, rows in seq.items()}


# ---------------- oracle (enumerate machine sequences) ----------------


def oracle_jobshop(problem: JobShopProblem) -> dict[str, Any]:
    """Exact for tiny instances: enumerate all per-machine operation orders,
    derive the earliest-start schedule for each (longest path), take min makespan."""
    ops = _ops(problem)
    per_machine: dict[str, list[Operation]] = {}
    for _, op in ops:
        per_machine.setdefault(op.machine, []).append(op)

    orders_per_machine = []
    for m in problem.machines:
        ml = per_machine.get(m, [])
        if len(ml) > 4:
            raise ValueError("oracle supports <=4 ops per machine")
        orders_per_machine.append(list(permutations(ml)))

    best = None
    for combo in product(*orders_per_machine):
        seq = {m: list(order) for m, order in zip(problem.machines, combo)}
        sched = earliest_schedule_from_sequences(problem, seq)
        if sched is None:
            continue
        makespan = max(r["end"] for r in sched)
        if best is None or makespan < best["makespan"]:
            best = {"status": "OPTIMAL", "makespan": makespan, "schedule": sched}
    if best is None:
        return {"status": SolveStatus.PROVEN_INFEASIBLE.value, "makespan": None, "schedule": []}
    return best


def _job_predecessor_end(problem: JobShopProblem, job_id: str, op_id: str, end_at: dict[str, int]) -> int | None:
    job = next(j for j in problem.jobs if j.id == job_id)
    ready = 0
    for op in job.operations:
        if op.id == op_id:
            return ready
        if op.id not in end_at:
            return None  # predecessor not scheduled yet
        ready = end_at[op.id]
    return ready
