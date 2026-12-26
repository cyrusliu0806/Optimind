"""Independent confirmation experiment (frozen before execution).

协议冻结纪律（Rule §9）：本文件 + confirm_spec.json 在运行前冻结并记录 SHA256；
种子与 dev split（101-106/201-202/301-307）完全错开；三策略代码路径与 dev
完全相同（无任何重调参）；结果 JSONL 只增不删，负结果与平局全保留。

Frozen protocol (Rule §9): this file and confirm_spec.json are frozen with
SHA256 recorded BEFORE any run; seeds are disjoint from the dev split; the
three strategies share the exact dev code path (no retuning); result JSONL is
append-only and keeps ties and negative results.
"""
import hashlib
import json
import random
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src"))

from optimind.v2.agent import AdaptiveAgent, FixedPortfolioAgent, FixedSingleAgent  # noqa: E402
from optimind.v2.base import Budget  # noqa: E402
from optimind.v2.problems import run_oracle  # noqa: E402

BUDGET_SECONDS = 3.0
HERE = Path(__file__).parent
SPEC_PATH = HERE / "confirm_spec.json"


def gen_knapsack(seed, n, correlated):
    rng = random.Random(seed)
    items = []
    for i in range(n):
        w = rng.randint(5, 60)
        v = w + rng.randint(1, 5) if correlated else rng.randint(10, 90)
        items.append({"id": f"i{i}", "weight": w, "value": v})
    cap = sum(it["weight"] for it in items) // (2 if correlated else 3)
    return {"items": items, "capacity": cap}


def gen_assignment(seed, n, block_frac):
    rng = random.Random(seed)
    costs = [[rng.randint(1, 50) for _ in range(n)] for _ in range(n)]
    allowed = [[True] * n for _ in range(n)]
    target = max(1, int(n * n * block_frac))
    blocked = 0
    for _ in range(2000):
        if blocked >= target:
            break
        a, t = rng.randrange(n), rng.randrange(n)
        if sum(allowed[x][t] for x in range(n)) > 1 and sum(allowed[a]) > 1:
            allowed[a][t] = False
            blocked += 1
    return {"agent_ids": [f"a{i}" for i in range(n)], "task_ids": [f"t{i}" for i in range(n)],
            "costs": costs, "allowed": allowed, "agent_capacity": 1}


def gen_square_jssp(seed, m):
    rng = random.Random(seed)
    return {"machines": [f"m{i}" for i in range(m)],
            "jobs": [{"id": f"j{k}", "operations": [
                {"id": f"o{k}_{i}", "machine": f"m{(k + i) % m}", "duration": rng.randint(10, 99)}
                for i in range(m)]} for k in range(m)]}


# ---- frozen instance matrix: 3 types x 3 tiers x 4 seeds = 36 (seeds disjoint from dev) ----
def build_spec():
    spec = []
    for seed in (10001, 10002, 10003, 10004):
        spec.append({"type": "knapsack", "tier": "S", "seed": seed, "payload": gen_knapsack(seed, 30, False)})
        spec.append({"type": "knapsack", "tier": "M", "seed": seed + 100, "payload": gen_knapsack(seed + 100, 300, True)})
        spec.append({"type": "knapsack", "tier": "H", "seed": seed + 200, "payload": gen_knapsack(seed + 200, 2000, True)})
    for seed in (20001, 20002, 20003, 20004):
        spec.append({"type": "assignment", "tier": "S", "seed": seed, "payload": gen_assignment(seed, 6, 0.0)})
        spec.append({"type": "assignment", "tier": "M", "seed": seed + 100, "payload": gen_assignment(seed + 100, 20, 0.10)})
        spec.append({"type": "assignment", "tier": "H", "seed": seed + 200, "payload": gen_assignment(seed + 200, 60, 0.15)})
    for seed in (30001, 30002, 30003, 30004):
        spec.append({"type": "jobshop", "tier": "S", "seed": seed, "payload": gen_square_jssp(seed, 6)})
        spec.append({"type": "jobshop", "tier": "M", "seed": seed + 100, "payload": gen_square_jssp(seed + 100, 12)})
        spec.append({"type": "jobshop", "tier": "H", "seed": seed + 200, "payload": gen_square_jssp(seed + 200, 18)})
    return spec


def run_one(ptype, payload, strategy):
    budget = Budget(max_wall_seconds=BUDGET_SECONDS)
    agent = {"A": FixedSingleAgent(budget=budget), "B": FixedPortfolioAgent(budget=budget), "C": AdaptiveAgent(budget=budget)}[strategy]
    t0 = time.monotonic()
    rep = agent.run(payload)
    wall = time.monotonic() - t0
    best = rep.get("best")
    return {"strategy": strategy, "wall": round(wall, 3),
            "objective": best.get("objective") if best else None,
            "solver": best.get("solver") if best else None,
            "proven": bool(rep.get("stop_reason") == "proven"),
            "violations": len(rep.get("consistency_violations") or [])}


def main():
    spec = build_spec()
    blob = json.dumps(spec, sort_keys=True, ensure_ascii=False).encode()
    spec_sha = hashlib.sha256(blob).hexdigest()
    SPEC_PATH.write_text(json.dumps(spec, ensure_ascii=False, indent=1))
    print(f"FROZEN SPEC sha256={spec_sha}  instances={len(spec)}  budget={BUDGET_SECONDS}s")

    out = HERE / "results" / f"strategies_confirm_{time.strftime('%Y%m%d_%H%M%S')}.jsonl"
    out.parent.mkdir(exist_ok=True)
    rows = []
    for i, inst in enumerate(spec):
        ptype, tier, seed = inst["type"], inst["tier"], inst["seed"]
        try:
            orc = run_oracle(ptype, inst["payload"])
            ref = orc.get("objective", orc.get("makespan"))
        except (ValueError, KeyError):
            ref = None
        for strat in ("A", "B", "C"):
            r = run_one(ptype, inst["payload"], strat)
            r.update({"type": ptype, "tier": tier, "seed": seed, "oracle_ref": ref,
                      "gap_vs_oracle": None if ref is None or r["objective"] is None
                      else round(abs(r["objective"] - ref) / max(abs(ref), 1e-9), 6)})
            rows.append(r)
            with open(out, "a") as f:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
        print(f"[{i+1}/{len(spec)}] {ptype}/{tier}/seed{seed} "
              + " ".join(f"{s}:{rows[-3+k]['objective']}({rows[-3+k]['wall']}s)" for k, s in enumerate("ABC")))

    # ---- frozen statistics: C vs A and C vs B, per tier ----
    print(f"\n== wins/ties/losses on objective (C vs X), identical objective = tie ==")
    for opp in ("A", "B"):
        for ptype in ("knapsack", "assignment", "jobshop"):
            for tier in ("S", "M", "H"):
                w = tl = 0
                insts = [r0 for r0 in rows if r0["type"] == ptype and r0["tier"] == tier]
                for k in range(0, len(insts), 3):
                    grp = insts[k:k + 3]
                    c = next(x for x in grp if x["strategy"] == "C")
                    o = next(x for x in grp if x["strategy"] == opp)
                    sense_min = ptype != "knapsack"
                    if c["objective"] is None or o["objective"] is None:
                        continue
                    better = (c["objective"] < o["objective"]) if sense_min else (c["objective"] > o["objective"])
                    worse = (c["objective"] > o["objective"]) if sense_min else (c["objective"] < o["objective"])
                    w += better; tl += worse
                print(f"  C vs {opp} {ptype}/{tier}: win={w} tie={4 - w - tl} loss={tl}")
    print(f"\nresults: {out}")
    print(f"spec sha256 (also frozen in {SPEC_PATH.name}): {spec_sha}")


if __name__ == "__main__":
    main()
