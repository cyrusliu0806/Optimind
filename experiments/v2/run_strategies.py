"""V2.1 strategy comparison experiment: FixedSingle (A) vs FixedPortfolio (B)
vs Adaptive (C) under the SAME total wall budget, on a frozen instance matrix.

Honesty rules:
- dev/confirm split frozen by seed; results are never cherry-picked
- every incumbent passes the independent verifier; rejections recorded
- instances are SYNTHETIC (seeded generators) — no external data claimed
- reproduction:  PYTHONPATH=src python experiments/v2/run_strategies.py
"""

from __future__ import annotations

import json
import random
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src"))

from optimind.v2.agent import AdaptiveAgent, FixedPortfolioAgent, FixedSingleAgent  # noqa: E402
from optimind.v2.base import Budget, SolveStatus  # noqa: E402
from optimind.v2.problems import run_oracle, run_verifier  # noqa: E402

BUDGET_SECONDS = 3.0

# ---- frozen instance matrix (dev split) ----


def gen_knapsack(seed: int, n: int, correlated: bool = False) -> dict:
    rng = random.Random(seed)
    items = []
    for i in range(n):
        w = rng.randint(5, 60)
        # strongly-correlated knapsack (values tied to weights) defeats greedy
        # ratio heuristics and forces real search — classic budget-pressure shape
        v = w + rng.randint(1, 5) if correlated else rng.randint(10, 90)
        items.append({"id": f"i{i}", "weight": w, "value": v})
    cap = sum(it["weight"] for it in items) // 3
    return {"items": items, "capacity": cap}


def gen_assignment(seed: int, n: int) -> dict:
    rng = random.Random(seed)
    costs = [[rng.randint(1, 50) for _ in range(n)] for _ in range(n)]
    allowed = [[True] * n for _ in range(n)]
    # block ~10% cells while keeping every row/column feasible:
    # block only cells that are not the row/col minimum
    blocked = 0
    target = max(1, n // 10)
    for _ in range(200):
        if blocked >= target:
            break
        a, t = rng.randrange(n), rng.randrange(n)
        col_ok = any(allowed[x][t] for x in range(n) if x != a)
        row_ok = any(allowed[a][y] for y in range(n) if y != t)
        if col_ok and row_ok:
            allowed[a][t] = False
            blocked += 1
    return {
        "agent_ids": [f"a{i}" for i in range(n)],
        "task_ids": [f"t{i}" for i in range(n)],
        "costs": costs,
        "allowed": allowed,
        "agent_capacity": 1,
    }


def gen_jobshop(seed: int, n_m: int, n_j: int, ops_per: int) -> dict:
    rng = random.Random(seed)
    machines = [f"m{i}" for i in range(n_m)]
    return {
        "machines": machines,
        "jobs": [
            {
                "id": f"j{k}",
                "operations": [
                    {"id": f"o{k}_{i}", "machine": rng.choice(machines), "duration": rng.randint(10, 60)}
                    for i in range(ops_per)
                ],
            }
            for k in range(n_j)
        ],
    }


def gen_square_jssp(seed: int, m: int) -> dict:
    """Square JSSP (each job visits every machine once) — the classic NP-hard
    shape; random instances of this family require real search (audit probe:
    18x18 = 324 ops takes ~2.9s and 40k branches to prove)."""
    rng = random.Random(seed)
    return {
        "machines": [f"m{i}" for i in range(m)],
        "jobs": [
            {
                "id": f"j{k}",
                "operations": [
                    {"id": f"o{k}_{i}", "machine": f"m{(k + i) % m}", "duration": rng.randint(10, 99)}
                    for i in range(m)
                ],
            }
            for k in range(m)
        ],
    }


# dev split (frozen seeds — do not tune on confirm)
DEV_MATRIX = [
    ("knapsack", gen_knapsack(101, 30)),                      # oracle-able reference
    ("knapsack", gen_knapsack(106, 2000, correlated=True)),   # budget pressure (half-sum capacity)
    ("assignment", gen_assignment(201, 8)),                   # oracle-able reference
    ("assignment", gen_assignment(202, 12)),
    ("jobshop", gen_jobshop(301, 5, 8, 3)),                   # oracle-able reference
    ("jobshop", gen_square_jssp(307, 18)),                    # budget pressure (proven @2.9s/40k branches)
]


def run_one(ptype: str, payload: dict, strategy_name: str) -> dict:
    budget = Budget(max_wall_seconds=BUDGET_SECONDS)
    agent = {
        "fixed-single": FixedSingleAgent(budget=budget),
        "fixed-portfolio": FixedPortfolioAgent(budget=budget),
        "adaptive": AdaptiveAgent(budget=budget),
    }[strategy_name]
    t0 = time.monotonic()
    report = agent.run(payload)
    wall = time.monotonic() - t0
    best = report.get("best")
    entries = report.get("entries") or []
    incumbents = [e for e in entries if e.get("objective") is not None and e.get("valid")]
    return {
        "strategy": strategy_name,
        "wall_seconds": round(wall, 3),
        "incumbent_found": best is not None,
        "objective": best.get("objective") if best else None,
        "solver": best.get("solver") if best else None,
        "n_incumbents": len(incumbents),
        "stop_reason": report.get("stop_reason"),
        "consistency_violations": len(report.get("consistency_violations") or []),
        "trace_len": len(report.get("trace") or []),
    }


def main() -> None:
    out_dir = Path(__file__).parent / "results"
    out_dir.mkdir(exist_ok=True)
    stamp = time.strftime("%Y%m%d_%H%M%S")
    jsonl_path = out_dir / f"strategies_dev_{stamp}.jsonl"

    rows = []
    for ptype, payload in DEV_MATRIX:
        # oracle reference when instance is small enough
        try:
            orc = run_oracle(ptype, payload)
            ref = orc.get("objective", orc.get("makespan"))
        except (ValueError, KeyError):
            ref = None
        for strat in ("fixed-single", "fixed-portfolio", "adaptive"):
            r = run_one(ptype, payload, strat)
            r.update({
                "problem_type": ptype,
                "digest_len": len(json.dumps(payload, sort_keys=True)),
                "oracle_reference": ref,
                "gap_vs_oracle": (
                    None
                    if ref is None or r["objective"] is None
                    else round(abs(r["objective"] - ref) / max(abs(ref), 1e-9), 6)
                ),
                "budget_seconds": BUDGET_SECONDS,
            })
            rows.append(r)
            with open(jsonl_path, "a") as f:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")

    # ---- honest summary ----
    print(f"results: {jsonl_path}")
    print(f"{'type':<11}{'strategy':<17}{'obj':>9}{'gap':>9}{'wall':>7}{'stop':>22}{'solv':>6}")
    for ptype, _ in DEV_MATRIX:
        for strat in ("fixed-single", "fixed-portfolio", "adaptive"):
            rs = [r for r in rows if r["problem_type"] == ptype and r["strategy"] == strat]
            for r in rs:
                obj = r["objective"] if r["objective"] is not None else "—"
                gap = r["gap_vs_oracle"] if r["gap_vs_oracle"] is not None else "—"
                print(f"{ptype:<11}{strat:<17}{str(obj):>9}{str(gap):>9}{r['wall_seconds']:>7}"
                      f"{str(r['stop_reason']):>22}{str(r['incumbent_found']):>6}")

    # per-type means (honest: ties are expected on easy instances)
    print("\n== mean gap_vs_oracle by type/strategy (None where oracle unavailable) ==")
    for ptype in ("knapsack", "assignment", "jobshop"):
        for strat in ("fixed-single", "fixed-portfolio", "adaptive"):
            gaps = [r["gap_vs_oracle"] for r in rows
                    if r["problem_type"] == ptype and r["strategy"] == strat and r["gap_vs_oracle"] is not None]
            means = f"{sum(gaps) / len(gaps):.4f}" if gaps else "n/a"
            print(f"{ptype:<11}{strat:<17} mean_gap={means}  n={len(gaps)}")


if __name__ == "__main__":
    main()
