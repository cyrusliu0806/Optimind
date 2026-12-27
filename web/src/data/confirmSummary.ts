// Computed directly from experiments/results/strategies_confirm_20261226_183007.jsonl
// (108 frozen rows: 36 independent instances × 3 strategies, 4 seeds per tier).
export interface ConfirmRow {
  type: "knapsack" | "assignment" | "jobshop";
  tier: "S" | "M" | "H";
  n: number;
  win: number;
  tie: number;
  loss: number;
  provenC: number;
  meanObjA: number;
  meanObjB: number;
  meanObjC: number;
  meanWallA: number;
  meanWallB: number;
  meanWallC: number;
}

export const CONFIRM_META = {
  file: "experiments/results/strategies_confirm_20261226_183007.jsonl",
  totalRows: 108,
  totalInstances: 36,
  seedsPerTier: 4,
  totalViolations: 0,
  provenByAdaptive: 32,
  budgetSeconds: 3.0,
} as const;

export const CONFIRM_SUMMARY: ConfirmRow[] = [
  { type: "knapsack", tier: "S", n: 4, win: 0, tie: 4, loss: 0, provenC: 4, meanObjA: 977, meanObjB: 977, meanObjC: 977, meanWallA: 0.0018, meanWallB: 0.0013, meanWallC: 0 },
  { type: "knapsack", tier: "M", n: 4, win: 0, tie: 4, loss: 0, provenC: 4, meanObjA: 5521.5, meanObjB: 5521.5, meanObjC: 5521.5, meanWallA: 0.012, meanWallB: 0.0788, meanWallC: 0.063 },
  { type: "knapsack", tier: "H", n: 4, win: 0, tie: 4, loss: 0, provenC: 4, meanObjA: 37029.5, meanObjB: 37029.5, meanObjC: 37029.5, meanWallA: 0.7002, meanWallB: 0.867, meanWallC: 0.7067 },
  { type: "assignment", tier: "S", n: 4, win: 0, tie: 4, loss: 0, provenC: 4, meanObjA: 63.75, meanObjB: 63.75, meanObjC: 63.75, meanWallA: 0.0025, meanWallB: 0.002, meanWallC: 0 },
  { type: "assignment", tier: "M", n: 4, win: 0, tie: 4, loss: 0, provenC: 4, meanObjA: 86, meanObjB: 86, meanObjC: 86, meanWallA: 0.3802, meanWallB: 0.3678, meanWallC: 0 },
  { type: "assignment", tier: "H", n: 4, win: 4, tie: 0, loss: 0, provenC: 4, meanObjA: 465, meanObjB: 114, meanObjC: 114, meanWallA: 2.8162, meanWallB: 3.0068, meanWallC: 0.003 },
  { type: "jobshop", tier: "S", n: 4, win: 0, tie: 4, loss: 0, provenC: 4, meanObjA: 447.75, meanObjB: 447.75, meanObjC: 447.75, meanWallA: 0.0045, meanWallB: 0.0072, meanWallC: 0.004 },
  { type: "jobshop", tier: "M", n: 4, win: 0, tie: 4, loss: 0, provenC: 4, meanObjA: 947.25, meanObjB: 947.25, meanObjC: 947.25, meanWallA: 0.1215, meanWallB: 0.2575, meanWallC: 0.1237 },
  { type: "jobshop", tier: "H", n: 4, win: 0, tie: 0, loss: 4, provenC: 0, meanObjA: 1358, meanObjB: 1358, meanObjC: 1385.25, meanWallA: 2.328, meanWallB: 2.926, meanWallC: 2.044 },
];

export const DEV_RUN_ROWS = [
  { inst: "Knapsack n=30", obj: "961", tA: 0.002, tB: 0.001, tC: 0.0 },
  { inst: "Knapsack n=2000", obj: "25,049", tA: 0.602, tB: 0.546, tC: 0.324 },
  { inst: "Assignment n=8 (blocked)", obj: "96", tA: 0.004, tB: 0.004, tC: 0.023 },
  { inst: "Assignment n=12", obj: "87", tA: 0.009, tB: 0.009, tC: 0.0 },
  { inst: "Job-Shop 5×8×3", obj: "275", tA: 0.003, tB: 0.004, tC: 0.003 },
  { inst: "Job-Shop 18×18 (324 ops)", obj: "1,330", tA: 0.875, tB: 1.712, tC: 0.848 },
];
