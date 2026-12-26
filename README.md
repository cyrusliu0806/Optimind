<div align="center">
  <img src="web/public/brand/logo.svg" alt="Optimind Logo" width="84" />
  <h1>Optimind</h1>
  <p><strong>Autonomous Optimization &amp; Decision Intelligence Platform</strong><br />自主优化、自适应算法组合与独立数学验证平台</p>
  <p>
    <a href="https://optimind-studio.pages.dev/">Live Platform</a> ·
    <a href="https://optimind.cyrus-ai-lab.workers.dev/api/capabilities">Open API Spec</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#quick-start">Quick Start</a>
  </p>
</div>

---

## Core Principle

**AI proposes; mathematics decides.** Every candidate solution produced by an exact solver, heuristic, or AI-modeled instance must pass an **independent verifier** that recomputes every constraint and objective from scratch with zero access to solver state.

| Problem Family | Solvers | Independent Verifier | Small-Scale Oracle |
| :--- | :--- | :--- | :--- |
| **0-1 Knapsack** | Exact DP, Greedy Ratio, Local Search (+ CP-SAT in Python/Docker) | Weight/capacity, uniqueness, exact value sum | `2^n` brute force (`n <= 18`) |
| **Assignment** | Exact Hungarian `O(n^3)`, Greedy Min-Cost (+ CP-SAT in Python/Docker) | Task uniqueness, agent capacity, blocked pairs, exact cost sum | `n!` permutations (`n <= 8`) |
| **Job-Shop Scheduling** | Exact Branch-and-Bound, SPT / LPT Dispatch, Local Search (+ CP-SAT) | Precedence chains, machine no-overlap, duration & makespan recompute | Exact BnB (`<= 10` ops) |

Status taxonomy: `OPTIMAL` · `FEASIBLE` · `UNKNOWN` · `TIMEOUT` · `PROVEN_INFEASIBLE` · `INVALID_SOLUTION`.

---

## Architecture

```mermaid
flowchart LR
  User["Browser / API Client"] --> Pages["Cloudflare Pages<br/>(optimind-studio.pages.dev)"]
  Pages -- "Service Binding: OPTIMIND<br/>(/health, /api/*)" --> Worker["Cloudflare Worker<br/>(optimind.cyrus-ai-lab.workers.dev)"]
  Worker --> Guard["128 KB Byte Cap + Concurrency Gate"]
  Guard --> AI["AI Modeling Layer<br/>(Anthropic / OpenAI compatible)"]
  Guard --> Solvers["Exact Solvers + Portfolio Router<br/>(DP · Hungarian · BnB · Dispatch)"]
  AI --> Verify["Schema Check + Independent Verifier"]
  Solvers --> Verify
```

For large-scale CP-SAT workloads, the full Python (`ortools`) engine and non-root `deploy/Dockerfile` ship in the same repository with identical `/api/*` contracts.

---

## Open API

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Readiness, limits (`128 KB` body cap, timeout, concurrency), and engine status. |
| `GET` | `/api/capabilities` | Supported problem types, solver portfolio, limits, and disclosures. |
| `GET` | `/api/examples` | Canonical runnable instances for Knapsack, Assignment, and Job-Shop. |
| `POST` | `/api/solve` | Solve with `fixed-single`, `fixed-portfolio`, or `adaptive` strategy. |
| `POST` | `/api/arena` | Side-by-side multi-algorithm benchmark under shared compute budgets. |
| `POST` | `/api/verify` | Independent verification of any candidate solution (tamper-proof recompute). |
| `POST` | `/api/oracle` | Exact brute-force reference for small instances. |
| `GET` | `/api/agent/status` | AI modeling availability and resource limits. |
| `POST` | `/api/agent/task` | End-to-end loop: NL → strict math model → validate → solve → verify. |

---

## Quick Start

```bash
# Python CP-SAT engine & test suite
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.lock && pip install -e . --no-deps
PYTHONPATH=src python -m pytest tests/ -q
uvicorn optimind.webapi:app --port 8031

# Web workspace
cd web && npm ci && npm run dev

# Cloudflare edge Worker
cd deployment/cloudflare-worker && npm ci && npm run typecheck && npm run dry-run
```

---

## Repository Layout

```text
.github/workflows/ci.yml      Automated CI (pytest, web build, Worker check, Docker build)
src/optimind/                 Python optimization engine (ortools CP-SAT, verifiers, AI layer)
tests/                        Unit, oracle, verifier-rejection, budget & API tests
deployment/cloudflare-worker/ Edge TypeScript solvers (DP, Hungarian, BnB), verifier & AI guard
deployment/pages-frontdoor/   Cloudflare Pages Service Binding frontdoor (_routes.json)
deploy/                       Non-root Dockerfile, docker-compose & nginx config
experiments/                  Frozen dev/confirm JSONL benchmarks (negative results retained)
web/                          React + Vite workspace (brand mark, KaiTi display, 7 studios)
docs/                         Design system & screenshots
scripts/                      Local development launcher
```

---

## Research Integrity

Frozen 36-instance confirmation experiments retain all negative results: adaptive routing ties overall solution quality, wins decisively where exact polynomial algorithms apply (Assignment via Hungarian), and loses on long-search-only instances (hard Job-Shop) where budget slicing dilutes CP-SAT. See `experiments/` and the **Research & Evidence** view.

Source code licensed under [MIT](LICENSE). See [ATTRIBUTION.md](ATTRIBUTION.md) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
