# Attribution & Provenance

Optimind is an independent product, but its mathematical engine did not appear
from nothing. Honest lineage:

- **研枢 VeriFlow** — a verifiable scientific-lab scheduling platform developed
  by team 衡序智研 for the Shanghai Jiao Tong University "交我创" agent
  competition (2025–2026). Source of origin: the private repository
  `Wency-wbw/optimind` (development branches `finals/veriflow-upgrade` and
  `feat/optimind-v2-autonomous-optimization`). That repository and its full
  history remain untouched and private.
- **The general-purpose optimization layer** (`src/optimind/v2/`) — a general-purpose optimization
  layer built on top of the same design philosophy (CP-SAT solving, independent
  verification, honest status taxonomy, shared budgets). Implemented 2026-12 by
  this project's authors on the `cyrusliu0806` account.
- The legacy VeriFlow research workbench is included in `web/` as a labeled
  legacy module; its backend is **not** part of this repository.

## Authors

- **Wency-wbw** — original VeriFlow product owner and co-author of the lineage.
- **cyrusliu0806** — Optimind V2 platform, adaptive agent layer, LLM integration,
  design system, experiments, and this repository.

## What was excluded from this public repository

Competition-specific material (research reports, submission packages, judges'
materials, internal audit documents referencing private infrastructure) stays
in the private origin repository. Synthetic experiment data and code-only
artifacts are published here; no credentials, private endpoints, or third-party
confidential content are included (see `THIRD_PARTY_NOTICES.md`).
