  <div align="center">
  <img src="web/public/brand/logo.svg" alt="Optimind Logo" width="84" />
  <h1>Optimind · 筹枢</h1>
  <p><strong>Verified Edge-Native Optimization &amp; Decision Intelligence Platform</strong><br />自主优化、多项式优先路由与零信任数学验证平台</p>
  <p><sub>Independent open-source platform — no affiliation with Microsoft <em>OptiMind</em> (arXiv:2509.22979, SLM fine-tuning).</sub></p>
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

## Platform Highlights

- **Swiss Blueprint Dual-Theme Workspace**: Distinct Drafting Alabaster light default (`#F6F5F1`, Blueprint Cobalt `#1D4ED8`, Proof Emerald `#0B7A5C`, Signal Vermilion `#D94624`) paired with Carbon Studio dark mode (`#0C0E14`), English default (`EN`) + full Chinese (`中文`), `Red Hat Display` + native `KaiTi` headings.
- **Plain-Language & Visual First (Zero JSON Required)**: Centered homepage command bar accepts one-sentence English or Chinese tasks directly; Studio offers spreadsheet-like visual item/cost/duration builders and click-to-block assignment toggles; Verify Center provides plain-English tamper claims with raw JSON neatly collapsed for developers.
- **Without vs. With Optimind Clarity**: Live side-by-side comparison across silent constraint violations (`claimed 200` vs `recomputed 83`), hard assignment cost/speed (`465 / 2.816s` vs `114 / 0.003s`), and missing-parameter fabrication refusal.
- **Live Interactive Visuals**: Knapsack capacity packing bar, Assignment cost-matrix heatmap with hatched blocked pairs, Job-Shop Gantt chart with uniform ticks and `Cmax` marker, Algorithm Arena bars, Router waterfall, and log-scale 9-cell confirmation chart.

---

## Peer Landscape & Technical Innovations

| Dimension | General LLMs | Microsoft *OptiMind* (arXiv:2509.22979) | Code-Gen OR Agents (`OptiMUS` / `CoE`) | Pure Solvers (`Gurobi` / `OR-Tools`) | **Optimind · 筹枢** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Core Paradigm | Zero-shot prose | SLM weight fine-tuning (RL) | Python/Pyomo script generation | Native exact solver library | **Typed IR + Zero-Trust Verification** |
| Execution Safety | No solver | Model-generated code | Arbitrary Python exec | Safe native library | **Typed Schema IR (zero `eval`)** |
| Missing-Data Gate | Often fabricates | Modeling focus | Limited | N/A | **Hard clarification stop** |
| Polynomial Auto-Routing | None | Single solver | Usually single solver | Manual selection | **DP / Hungarian first (`938×`)** |
| External Verification | None | Formulation checks | Rare | Trusts internal status | **Stateless recompute + Oracle + SHA-256** |
| Runtime Footprint | Cloud LLM API | GPU fine-tuned SLM | Python sandbox server | Heavy server/license | **`1 ms` Edge Worker + OR-Tools Docker** |
| *Where Peers Lead (Honest)* | *Open prose flexibility* | *Broader LP/MILP formulation* | *Broader ad-hoc MILP* | *100k+ var industrial LP* | *3+ core families, max proof rigor* |

Four core engineering innovations implemented in this repository:
1. **Typed Optimization IR** (`model_from_nl` → Pydantic/TS schema) instead of arbitrary Python code generation.
2. **Epistemic Separation & Zero-Trust Verification** (`run_verifier`, brute-force `run_oracle`, Consistency Alarm, SHA-256 digest).
3. **Feature-Driven Polynomial-First Router with Dual-Budget Ledger** (`extract_features`, `AdaptiveAgent`, monotonic wall clock + CP-SAT deterministic ledger).
4. **Falsifiable, Negative-Result-Retaining Benchmark Protocol** (append-only frozen JSONL, disjoint dev/confirm seeds).

---

## Research Integrity

Frozen 36-instance confirmation experiments (`108` recorded runs in `experiments/results/strategies_confirm_20261226_183007.jsonl`, `0` violations) retain all negative results: adaptive routing wins decisively where exact polynomial algorithms apply (hard Assignment via Hungarian: `0.003s` / cost `114` proven vs fixed CP-SAT `2.816s` / cost `465`, **`938×` speedup**), ties on Knapsack and S/M tiers, and loses on search-only hard Job-Shop (`18×18`, `4/4` loss: `1385.25` vs `1358`, `0/4` proven) where budget slicing dilutes CP-SAT. See the **Evidence** view.

Source code licensed under [MIT](LICENSE). See [ATTRIBUTION.md](ATTRIBUTION.md) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
