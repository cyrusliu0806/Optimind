# Optimind

**Autonomous Optimization & Decision Intelligence Platform**

*Complex Problems. Intelligent Decisions. Verified Solutions.*

Optimind models optimization problems, solves them with exact algorithms and
CP-SAT search under shared compute budgets, and requires every answer to pass
an **independent verifier**. It separates what solvers *claim* from what
mathematics *confirms*: solver-reported optimality is never presented as a
formal proof, and small instances are cross-checked against exact brute-force
oracles.

An adaptive agent layer converts natural-language requests into strict
mathematical models (bounded generate → validate → repair), then routes them
to a feature-driven portfolio — but **the LLM only proposes**; schema
validation and the independent verifier decide.

## Problem types (each with solver + independent verifier + exact oracle)

| Type | Solvers | Verifier checks |
| --- | --- | --- |
| 0-1 Knapsack | CP-SAT, exact DP, greedy-ratio, hill-climbing local search | weight/capacity + objective recomputation |
| Assignment | CP-SAT, Hungarian O(n³) (big-M blocked cells ⇒ infeasibility proof) | per-task uniqueness, agent capacity, disallowed pairs, objective |
| Job-Shop | CP-SAT interval model, SPT/LPT non-delay dispatch, adjacent-swap local search | precedence chains, machine no-overlap, duration exactness, makespan |

Honest status taxonomy: `OPTIMAL` (solver-reported proof) · `FEASIBLE`
(verified incumbent) · `UNKNOWN` / `TIMEOUT` (budget semantics, incumbent
preserved) · `PROVEN_INFEASIBLE` (proof only) · `INVALID_SOLUTION`
(verifier rejection — can never win the arena).

## Quick start

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.lock
pip install -e . --no-deps

# solver API (standalone, no database)
uvicorn optimind.v2.webapi:app --port 8031

# web workspace
cd web && npm ci && npm run dev     # http://localhost:5173
```

Optional LLM modeling: create a JSON config (`{"env": {"ANTHROPIC_AUTH_TOKEN":
"...", "ANTHROPIC_BASE_URL": "https://your-gateway", "ANTHROPIC_MODEL": "..."}}`)
and point `OPTIMIND_V2_LLM_CONFIG` at it. Without a provider, Optimind runs in
**Deterministic Mode** (structured instances only) and says so.

## Layout

```
src/optimind/v2/      engine: base/budget/cpsat_util, problems/* (solver+verifier+oracle),
                      algorithms.py, agent/ (fixed-single / fixed-portfolio / adaptive),
                      arena.py (portfolio & benchmark modes), llm/ (provider + NL modeling),
                      agent_loop.py, webapi.py (standalone FastAPI)
tests/v2/             unit + API tests (oracles, verifier-rejection battery, budget
                      interruption, consistency audit, LLM-layer zero-network fakes)
experiments/          frozen dev/confirm strategy comparisons (JSONL kept append-only,
                      negative results retained)
web/                  React + Vite workspace (Studio / Arena / Agent Intelligence /
                      Verification Center / Research & Evidence; dark-first design system)
docs/                 technical audits, design-system fusion matrix, competition matrix
deploy/               Dockerfile (non-root, healthcheck), compose, same-origin nginx
```

## Running tests

```bash
PYTHONPATH=src python -m pytest tests/ -q
```

## Research notes

Frozen experiments (36-instance confirmation set, seeds disjoint from the dev
set) show the adaptive policy **ties on solution quality** across strategies,
wins decisively where a fast exact algorithm exists (hard assignments via
Hungarian), and loses on long-search-only families (hard job-shop) where
budget slicing dilutes CP-SAT. Negative results are retained, not filtered —
see `docs/v2/` and `experiments/results/`.

## Attribution

Optimind's engine lineage traces to **研枢 VeriFlow**, a scientific-lab
scheduling platform built for the SJTU "交我创" agent competition (private
repo `Wency-wbw/optimind`, team 衡序智研). See [ATTRIBUTION.md](ATTRIBUTION.md).
