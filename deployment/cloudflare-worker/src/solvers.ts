export type ProblemType = "knapsack" | "assignment" | "jobshop";
export type SolveStatus =
  | "OPTIMAL"
  | "FEASIBLE"
  | "UNKNOWN"
  | "TIMEOUT"
  | "PROVEN_INFEASIBLE"
  | "INVALID_SOLUTION";

export interface LimitsConfig {
  knapsackItems: number;
  assignmentN: number;
  jobshopOps: number;
  jobshopMachines: number;
  coeffMax: number;
  durationMax: number;
}

export const LIMITS: LimitsConfig = {
  knapsackItems: 2000,
  assignmentN: 100,
  jobshopOps: 300,
  jobshopMachines: 20,
  coeffMax: 1_000_000_000,
  durationMax: 10_000_000,
};

export const EXAMPLES: Record<ProblemType, Record<string, any>> = {
  knapsack: {
    items: [
      { id: "gpu-hour", weight: 12, value: 48 },
      { id: "cryostat", weight: 7, value: 30 },
      { id: "mass-spec", weight: 5, value: 22 },
      { id: "cleanroom", weight: 9, value: 35 },
      { id: "microscope", weight: 4, value: 16 },
      { id: "wind-tunnel", weight: 15, value: 52 },
      { id: "sequencer", weight: 3, value: 13 },
      { id: "centrifuge", weight: 6, value: 24 },
    ],
    capacity: 25,
  },
  assignment: {
    agent_ids: ["team-alpha", "team-beta", "team-gamma", "team-delta"],
    task_ids: ["t-clean", "t-annotate", "t-train", "t-eval"],
    costs: [
      [4, 6, 9, 7],
      [5, 3, 8, 6],
      [7, 5, 4, 8],
      [6, 8, 5, 3],
    ],
    allowed: [
      [true, true, true, true],
      [true, true, true, true],
      [true, false, true, true],
      [true, true, true, true],
    ],
    agent_capacity: 1,
  },
  jobshop: {
    machines: ["m1", "m2"],
    jobs: [
      {
        id: "j1",
        operations: [
          { id: "o1", machine: "m1", duration: 3 },
          { id: "o2", machine: "m2", duration: 2 },
        ],
      },
      {
        id: "j2",
        operations: [
          { id: "o3", machine: "m2", duration: 4 },
          { id: "o4", machine: "m1", duration: 1 },
        ],
      },
    ],
  },
};

export interface VerifyResult {
  ok: boolean;
  violations: string[];
  recomputed_objective?: number | null;
}

export interface SolverEntry {
  solver: string;
  status: SolveStatus;
  objective: number | null;
  bound: number | null;
  gap: number | null;
  solve_seconds: number;
  termination_reason: string;
  certificate: string | null;
  valid: boolean;
  violations: string[];
  allocated_budget_seconds: number;
  solution: Record<string, any> | null;
}

export function detectProblemType(payload: Record<string, any>): ProblemType {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Problem payload must be a JSON object.");
  }
  const keys = Object.keys(payload);
  const has = (k: string) => keys.includes(k);
  if (has("items") && has("capacity")) return "knapsack";
  if (has("agent_ids") && has("task_ids") && has("costs")) return "assignment";
  if (has("machines") && has("jobs")) return "jobshop";
  throw new Error("Expected knapsack ({items, capacity}), assignment ({agent_ids, task_ids, costs}), or jobshop ({machines, jobs}).");
}

export function checkInstanceCaps(ptype: ProblemType, payload: Record<string, any>): string | null {
  try {
    if (ptype === "knapsack") {
      if (!Array.isArray(payload.items) || typeof payload.capacity !== "number" || !Number.isFinite(payload.capacity) || payload.capacity < 0) {
        return "invalid knapsack schema";
      }
      if (payload.items.length > LIMITS.knapsackItems) return `knapsack items exceed cap ${LIMITS.knapsackItems}`;
      for (const it of payload.items) {
        if (!it || typeof it.id !== "string" || typeof it.weight !== "number" || typeof it.value !== "number") return "invalid knapsack item";
        if (it.weight < 0 || it.value < 0 || it.weight > LIMITS.coeffMax || it.value > LIMITS.coeffMax) return "knapsack coefficient out of bounds";
      }
      return null;
    }
    if (ptype === "assignment") {
      const { agent_ids, task_ids, costs } = payload;
      if (!Array.isArray(agent_ids) || !Array.isArray(task_ids) || !Array.isArray(costs)) return "invalid assignment schema";
      if (Math.max(agent_ids.length, task_ids.length) > LIMITS.assignmentN) return `assignment size exceeds cap ${LIMITS.assignmentN}`;
      if (costs.length !== agent_ids.length) return "costs row count must match agent_ids";
      for (const row of costs) {
        if (!Array.isArray(row) || row.length !== task_ids.length) return "costs column count must match task_ids";
        for (const c of row) {
          if (typeof c !== "number" || !Number.isFinite(c) || Math.abs(c) > LIMITS.coeffMax) return "assignment cost out of bounds";
        }
      }
      return null;
    }
    if (ptype === "jobshop") {
      const { machines, jobs } = payload;
      if (!Array.isArray(machines) || !Array.isArray(jobs)) return "invalid jobshop schema";
      if (machines.length > LIMITS.jobshopMachines) return `jobshop machines exceed cap ${LIMITS.jobshopMachines}`;
      const machineSet = new Set(machines);
      let ops = 0;
      for (const j of jobs) {
        if (!j || typeof j.id !== "string" || !Array.isArray(j.operations)) return "invalid jobshop job";
        ops += j.operations.length;
        for (const op of j.operations) {
          if (!op || typeof op.id !== "string" || !machineSet.has(op.machine) || typeof op.duration !== "number" || op.duration < 0 || op.duration > LIMITS.durationMax) {
            return "invalid jobshop operation";
          }
        }
      }
      if (ops > LIMITS.jobshopOps) return `jobshop ops exceed cap ${LIMITS.jobshopOps}`;
      return null;
    }
    return "unsupported problem type";
  } catch {
    return "invalid instance structure";
  }
}

export async function digestProblem(payload: Record<string, any>): Promise<string> {
  const canonical = JSON.stringify(payload, Object.keys(payload).sort());
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

// ============================================================================
// Independent Verifiers (recompute every constraint & objective from scratch)
// ============================================================================

export function verifyKnapsack(problem: Record<string, any>, solution: Record<string, any>): VerifyResult {
  const violations: string[] = [];
  const items = new Map<string, { weight: number; value: number }>();
  for (const it of problem.items || []) items.set(String(it.id), { weight: Number(it.weight), value: Number(it.value) });
  const selected = solution?.selected;
  if (!Array.isArray(selected)) return { ok: false, violations: ["solution.selected must be an array of item IDs"] };
  const seen = new Set<string>();
  let totalW = 0;
  let totalV = 0;
  for (const id of selected) {
    const key = String(id);
    if (seen.has(key)) violations.push(`duplicate item: ${key}`);
    seen.add(key);
    const it = items.get(key);
    if (!it) {
      violations.push(`unknown item: ${key}`);
      continue;
    }
    totalW += it.weight;
    totalV += it.value;
  }
  if (totalW > Number(problem.capacity) + 1e-9) {
    violations.push(`capacity exceeded: weight ${totalW} > capacity ${problem.capacity}`);
  }
  if (typeof solution?.objective === "number" && Math.abs(solution.objective - totalV) > 1e-6) {
    violations.push(`objective mismatch: claimed ${solution.objective}, recomputed ${totalV}`);
  }
  return { ok: violations.length === 0, violations, recomputed_objective: totalV };
}

export function verifyAssignment(problem: Record<string, any>, solution: Record<string, any>): VerifyResult {
  const violations: string[] = [];
  const agents: string[] = problem.agent_ids;
  const tasks: string[] = problem.task_ids;
  const costs: number[][] = problem.costs;
  const allowed: boolean[][] | undefined = problem.allowed;
  const cap = typeof problem.agent_capacity === "number" ? problem.agent_capacity : 1;

  const assignments = solution?.assignments;
  if (!assignments || typeof assignments !== "object") {
    return { ok: false, violations: ["solution.assignments must be an object mapping task_id -> agent_id"] };
  }
  const agentIdx = new Map(agents.map((a, i) => [a, i]));
  const taskIdx = new Map(tasks.map((t, i) => [t, i]));
  const load = new Map<string, number>();
  let totalCost = 0;

  for (const t of tasks) {
    if (!(t in assignments)) violations.push(`unassigned task: ${t}`);
  }
  for (const [taskId, agentId] of Object.entries(assignments)) {
    const ti = taskIdx.get(taskId);
    const ai = agentIdx.get(String(agentId));
    if (ti === undefined) {
      violations.push(`unknown task: ${taskId}`);
      continue;
    }
    if (ai === undefined) {
      violations.push(`unknown agent: ${String(agentId)}`);
      continue;
    }
    if (allowed && allowed[ai] && allowed[ai][ti] === false) {
      violations.push(`disallowed assignment: ${String(agentId)} -> ${taskId}`);
    }
    load.set(String(agentId), (load.get(String(agentId)) || 0) + 1);
    totalCost += Number(costs[ai][ti]);
  }
  for (const [agentId, count] of load.entries()) {
    if (count > cap) violations.push(`agent capacity exceeded: ${agentId} assigned ${count} > ${cap}`);
  }
  if (typeof solution?.objective === "number" && Math.abs(solution.objective - totalCost) > 1e-6) {
    violations.push(`objective mismatch: claimed ${solution.objective}, recomputed ${totalCost}`);
  }
  return { ok: violations.length === 0, violations, recomputed_objective: totalCost };
}

export function verifyJobshop(problem: Record<string, any>, solution: Record<string, any>): VerifyResult {
  const violations: string[] = [];
  const rawOps = solution?.schedule;
  if (!Array.isArray(rawOps)) return { ok: false, violations: ["solution.schedule must be an array of operations"] };

  const expected = new Map<string, { job: string; index: number; machine: string; duration: number }>();
  const jobCounts = new Map<string, number>();
  for (const j of problem.jobs || []) {
    jobCounts.set(j.id, j.operations.length);
    j.operations.forEach((op: any, idx: number) => {
      expected.set(String(op.id), { job: String(j.id), index: idx, machine: String(op.machine), duration: Number(op.duration) });
    });
  }

  const placed = new Map<string, { start: number; end: number; machine: string; job: string; index: number }>();
  for (const rec of rawOps) {
    const id = String(rec?.op_id ?? rec?.id ?? "");
    const exp = expected.get(id);
    if (!exp) {
      violations.push(`unknown operation: ${id}`);
      continue;
    }
    if (placed.has(id)) violations.push(`duplicate operation: ${id}`);
    const start = Number(rec.start);
    const end = Number(rec.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < -1e-9) {
      violations.push(`invalid timing for ${id}`);
      continue;
    }
    if (Math.abs(end - start - exp.duration) > 1e-6) {
      violations.push(`duration mismatch for ${id}: ${end - start} != ${exp.duration}`);
    }
    if (rec.machine && String(rec.machine) !== exp.machine) {
      violations.push(`machine mismatch for ${id}: ${rec.machine} != ${exp.machine}`);
    }
    placed.set(id, { start, end, machine: exp.machine, job: exp.job, index: exp.index });
  }
  for (const id of expected.keys()) {
    if (!placed.has(id)) violations.push(`missing operation: ${id}`);
  }

  // Precedence within each job
  for (const j of problem.jobs || []) {
    for (let i = 1; i < j.operations.length; i++) {
      const prev = placed.get(String(j.operations[i - 1].id));
      const curr = placed.get(String(j.operations[i].id));
      if (prev && curr && curr.start < prev.end - 1e-6) {
        violations.push(`precedence violated: ${j.operations[i].id} starts before ${j.operations[i - 1].id} ends`);
      }
    }
  }

  // Machine no-overlap
  const byMachine = new Map<string, Array<{ id: string; start: number; end: number }>>();
  for (const [id, rec] of placed.entries()) {
    if (!byMachine.has(rec.machine)) byMachine.set(rec.machine, []);
    byMachine.get(rec.machine)!.push({ id, start: rec.start, end: rec.end });
  }
  for (const [machine, list] of byMachine.entries()) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) {
      if (list[i].start < list[i - 1].end - 1e-6) {
        violations.push(`machine overlap on ${machine}: ${list[i - 1].id} and ${list[i].id}`);
      }
    }
  }

  const makespan = placed.size ? Math.max(...[...placed.values()].map((r) => r.end)) : 0;
  if (typeof solution?.objective === "number" && Math.abs(solution.objective - makespan) > 1e-6) {
    violations.push(`objective mismatch: claimed ${solution.objective}, recomputed makespan ${makespan}`);
  }
  return { ok: violations.length === 0, violations, recomputed_objective: makespan };
}

export function runVerifier(ptype: ProblemType, problem: Record<string, any>, solution: Record<string, any>): VerifyResult {
  if (ptype === "knapsack") return verifyKnapsack(problem, solution);
  if (ptype === "assignment") return verifyAssignment(problem, solution);
  return verifyJobshop(problem, solution);
}

// ============================================================================
// Exact & Heuristic Solvers (genuine math — zero mocks)
// ============================================================================

function knapsackGreedy(problem: Record<string, any>): { selected: string[]; objective: number } {
  const cap = Number(problem.capacity);
  const items = [...problem.items].map((it: any) => ({
    id: String(it.id),
    weight: Number(it.weight),
    value: Number(it.value),
    ratio: Number(it.weight) > 0 ? Number(it.value) / Number(it.weight) : Infinity,
  }));
  items.sort((a, b) => b.ratio - a.ratio || b.value - a.value);
  let w = 0;
  let v = 0;
  const selected: string[] = [];
  for (const it of items) {
    if (w + it.weight <= cap) {
      selected.push(it.id);
      w += it.weight;
      v += it.value;
    }
  }
  return { selected, objective: v };
}

function knapsackLocalSearch(problem: Record<string, any>): { selected: string[]; objective: number } {
  const cap = Number(problem.capacity);
  const items = problem.items.map((it: any) => ({ id: String(it.id), weight: Number(it.weight), value: Number(it.value) }));
  const seed = new Set(knapsackGreedy(problem).selected);
  const totals = () => {
    let w = 0;
    let v = 0;
    for (const it of items) {
      if (seed.has(it.id)) {
        w += it.weight;
        v += it.value;
      }
    }
    return { w, v };
  };
  let improved = true;
  let steps = 0;
  while (improved && steps < 200) {
    improved = false;
    steps++;
    const { w, v } = totals();
    // 1-swap improvement
    for (const outItem of items) {
      if (!seed.has(outItem.id)) continue;
      for (const inItem of items) {
        if (seed.has(inItem.id)) continue;
        const nw = w - outItem.weight + inItem.weight;
        const nv = v - outItem.value + inItem.value;
        if (nw <= cap && nv > v + 1e-9) {
          seed.delete(outItem.id);
          seed.add(inItem.id);
          improved = true;
          break;
        }
      }
      if (improved) break;
    }
    if (!improved) {
      // 1-add if room exists
      const cur = totals();
      for (const inItem of items) {
        if (!seed.has(inItem.id) && cur.w + inItem.weight <= cap && inItem.value > 0) {
          seed.add(inItem.id);
          improved = true;
          break;
        }
      }
    }
  }
  const { v } = totals();
  return { selected: [...seed], objective: v };
}

function knapsackExactDP(problem: Record<string, any>): { selected: string[]; objective: number; exact: boolean } {
  const cap = Number(problem.capacity);
  const items = problem.items.map((it: any) => ({ id: String(it.id), weight: Number(it.weight), value: Number(it.value) }));
  const intCap = Math.floor(cap);
  const allInt = Number.isInteger(cap) && items.every((it: any) => Number.isInteger(it.weight));
  if (!allInt || intCap > 50_000 || items.length * intCap > 5_000_000) {
    const ls = knapsackLocalSearch(problem);
    return { ...ls, exact: false };
  }
  const n = items.length;
  const dp = new Float64Array(intCap + 1);
  const take = new Uint8Array(n * (intCap + 1));
  for (let i = 0; i < n; i++) {
    const w = items[i].weight;
    const val = items[i].value;
    const base = i * (intCap + 1);
    for (let c = intCap; c >= w; c--) {
      if (dp[c - w] + val > dp[c]) {
        dp[c] = dp[c - w] + val;
        take[base + c] = 1;
      }
    }
  }
  const selected: string[] = [];
  let c = intCap;
  for (let i = n - 1; i >= 0; i--) {
    if (take[i * (intCap + 1) + c] === 1) {
      selected.push(items[i].id);
      c -= items[i].weight;
    }
  }
  selected.reverse();
  return { selected, objective: dp[intCap], exact: true };
}

// Exact Kuhn-Munkres (Hungarian) O(n^3) supporting rectangular & capacity > 1 & blocked cells.
function hungarianSolve(problem: Record<string, any>): {
  status: SolveStatus;
  solution: { assignments: Record<string, string>; objective: number } | null;
} {
  const agents: string[] = problem.agent_ids;
  const tasks: string[] = problem.task_ids;
  const costs: number[][] = problem.costs;
  const allowed: boolean[][] | undefined = problem.allowed;
  const cap = Math.max(1, Math.floor(Number(problem.agent_capacity ?? 1)));

  const slots: Array<{ agentIdx: number; agentId: string }> = [];
  for (let ai = 0; ai < agents.length; ai++) {
    for (let k = 0; k < cap; k++) slots.push({ agentIdx: ai, agentId: agents[ai] });
  }
  const m = slots.length;
  const n = tasks.length;
  if (n > m) return { status: "PROVEN_INFEASIBLE", solution: null };

  let maxAbs = 1;
  for (const row of costs) for (const v of row) maxAbs = Math.max(maxAbs, Math.abs(Number(v)));
  const BIG_M = maxAbs * (n + 2) + 1_000_000;

  // Classic 1-indexed Hungarian for m rows x n cols (m >= n) -> transpose if needed
  const N = Math.max(m, n);
  const a: number[][] = Array.from({ length: N + 1 }, () => new Array<number>(N + 1).fill(0));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const slot = slots[j - 1];
      const ok = !allowed || !allowed[slot.agentIdx] || allowed[slot.agentIdx][i - 1] !== false;
      a[i][j] = ok ? Number(costs[slot.agentIdx][i - 1]) : BIG_M;
    }
    for (let j = m + 1; j <= N; j++) a[i][j] = BIG_M;
  }

  const u = new Array<number>(N + 1).fill(0);
  const v = new Array<number>(N + 1).fill(0);
  const p = new Array<number>(N + 1).fill(0);
  const way = new Array<number>(N + 1).fill(0);

  for (let i = 1; i <= N; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(N + 1).fill(Infinity);
    const used = new Array<boolean>(N + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= N; j++) {
        if (!used[j]) {
          const cur = a[i0][j] - u[i0] - v[j];
          if (cur < minv[j]) {
            minv[j] = cur;
            way[j] = j0;
          }
          if (minv[j] < delta) {
            delta = minv[j];
            j1 = j;
          }
        }
      }
      for (let j = 0; j <= N; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  const assignments: Record<string, string> = {};
  let total = 0;
  for (let j = 1; j <= N; j++) {
    const ti = p[j];
    if (ti >= 1 && ti <= n) {
      if (j > m) return { status: "PROVEN_INFEASIBLE", solution: null };
      const slot = slots[j - 1];
      const ok = !allowed || !allowed[slot.agentIdx] || allowed[slot.agentIdx][ti - 1] !== false;
      if (!ok || a[ti][j] >= BIG_M / 2) return { status: "PROVEN_INFEASIBLE", solution: null };
      assignments[tasks[ti - 1]] = slot.agentId;
      total += Number(costs[slot.agentIdx][ti - 1]);
    }
  }
  return { status: "OPTIMAL", solution: { assignments, objective: total } };
}

function jobshopDispatch(problem: Record<string, any>, rule: "spt" | "lpt") {
  const jobs = problem.jobs;
  const jobNext = jobs.map(() => 0);
  const jobReady = jobs.map(() => 0);
  const machineReady = new Map<string, number>();
  for (const m of problem.machines) machineReady.set(String(m), 0);

  const schedule: Array<{ op_id: string; job: string; machine: string; start: number; end: number }> = [];
  const totalOps = jobs.reduce((s: number, j: any) => s + j.operations.length, 0);

  for (let done = 0; done < totalOps; done++) {
    let best: { ji: number; op: any; est: number; end: number } | null = null;
    for (let ji = 0; ji < jobs.length; ji++) {
      const oi = jobNext[ji];
      if (oi >= jobs[ji].operations.length) continue;
      const op = jobs[ji].operations[oi];
      const est = Math.max(jobReady[ji], machineReady.get(String(op.machine)) ?? 0);
      const end = est + Number(op.duration);
      if (!best) {
        best = { ji, op, est, end };
      } else if (est < best.est) {
        best = { ji, op, est, end };
      } else if (est === best.est) {
        if (rule === "spt" ? Number(op.duration) < Number(best.op.duration) : Number(op.duration) > Number(best.op.duration)) {
          best = { ji, op, est, end };
        }
      }
    }
    if (!best) break;
    schedule.push({
      op_id: String(best.op.id),
      job: String(jobs[best.ji].id),
      machine: String(best.op.machine),
      start: best.est,
      end: best.end,
    });
    jobNext[best.ji] += 1;
    jobReady[best.ji] = best.end;
    machineReady.set(String(best.op.machine), best.end);
  }
  const makespan = schedule.length ? Math.max(...schedule.map((r) => r.end)) : 0;
  return { schedule, objective: makespan };
}

function jobshopBranchAndBound(problem: Record<string, any>, deadlineMs: number): {
  schedule: Array<{ op_id: string; job: string; machine: string; start: number; end: number }>;
  objective: number;
  proven: boolean;
} {
  const jobs = problem.jobs;
  const totalOps = jobs.reduce((s: number, j: any) => s + j.operations.length, 0);
  const seed = jobshopDispatch(problem, "spt");
  let bestObj = seed.objective;
  let bestSched = seed.schedule;
  if (totalOps > 12) return { schedule: bestSched, objective: bestObj, proven: false };

  const jobNext = jobs.map(() => 0);
  const jobReady = jobs.map(() => 0);
  const machineReady = new Map<string, number>();
  for (const m of problem.machines) machineReady.set(String(m), 0);
  const cur: Array<{ op_id: string; job: string; machine: string; start: number; end: number }> = [];
  let aborted = false;

  const remWork = () => {
    let maxRem = 0;
    for (let ji = 0; ji < jobs.length; ji++) {
      let sum = jobReady[ji];
      for (let k = jobNext[ji]; k < jobs[ji].operations.length; k++) sum += Number(jobs[ji].operations[k].duration);
      if (sum > maxRem) maxRem = sum;
    }
    return maxRem;
  };

  function dfs(depth: number) {
    if (aborted) return;
    if (Date.now() > deadlineMs) {
      aborted = true;
      return;
    }
    if (depth === totalOps) {
      const ms = cur.length ? Math.max(...cur.map((r) => r.end)) : 0;
      if (ms < bestObj) {
        bestObj = ms;
        bestSched = cur.map((r) => ({ ...r }));
      }
      return;
    }
    if (remWork() >= bestObj) return;
    const cands: Array<{ ji: number; est: number; op: any }> = [];
    for (let ji = 0; ji < jobs.length; ji++) {
      const oi = jobNext[ji];
      if (oi < jobs[ji].operations.length) {
        const op = jobs[ji].operations[oi];
        const est = Math.max(jobReady[ji], machineReady.get(String(op.machine)) ?? 0);
        if (est + Number(op.duration) < bestObj) cands.push({ ji, est, op });
      }
    }
    cands.sort((a, b) => a.est - b.est || Number(a.op.duration) - Number(b.op.duration));
    for (const c of cands) {
      const prevJR = jobReady[c.ji];
      const mKey = String(c.op.machine);
      const prevMR = machineReady.get(mKey) ?? 0;
      const end = c.est + Number(c.op.duration);
      jobNext[c.ji] += 1;
      jobReady[c.ji] = end;
      machineReady.set(mKey, end);
      cur.push({ op_id: String(c.op.id), job: String(jobs[c.ji].id), machine: mKey, start: c.est, end });
      dfs(depth + 1);
      cur.pop();
      jobNext[c.ji] -= 1;
      jobReady[c.ji] = prevJR;
      machineReady.set(mKey, prevMR);
    }
  }

  dfs(0);
  return { schedule: bestSched, objective: bestObj, proven: !aborted };
}

export function availableAlgorithms(ptype: ProblemType): string[] {
  if (ptype === "knapsack") return ["dp-exact", "greedy-ratio", "local-search"];
  if (ptype === "assignment") return ["hungarian", "greedy-min"];
  return ["bnb-exact", "spt-dispatch", "lpt-dispatch", "local-search-swap"];
}

export function runSolver(
  ptype: ProblemType,
  problem: Record<string, any>,
  solver: string,
  budgetSeconds: number,
): SolverEntry {
  const started = Date.now();
  const allocated = Math.max(0.05, budgetSeconds);
  const deadlineMs = started + allocated * 1000;

  let status: SolveStatus = "UNKNOWN";
  let solution: Record<string, any> | null = null;
  let bound: number | null = null;
  let cert: string | null = null;
  let reason = "completed";

  if (ptype === "knapsack") {
    if (solver === "dp-exact" || solver === "cp-sat") {
      const res = knapsackExactDP(problem);
      solution = { selected: res.selected, objective: res.objective };
      status = res.exact ? "OPTIMAL" : "FEASIBLE";
      bound = res.exact ? res.objective : null;
      cert = res.exact ? "EXACT_DP_OPTIMAL" : "HEURISTIC_FALLBACK";
    } else if (solver === "greedy-ratio") {
      solution = knapsackGreedy(problem);
      status = "FEASIBLE";
    } else {
      solution = knapsackLocalSearch(problem);
      status = "FEASIBLE";
    }
  } else if (ptype === "assignment") {
    if (solver === "hungarian" || solver === "cp-sat") {
      const res = hungarianSolve(problem);
      status = res.status;
      solution = res.solution;
      if (status === "OPTIMAL" && solution) {
        bound = solution.objective;
        cert = "EXACT_HUNGARIAN_OPTIMAL";
      } else if (status === "PROVEN_INFEASIBLE") {
        cert = "EXACT_INFEASIBILITY_PROOF";
        reason = "infeasible";
      }
    } else {
      // Greedy min-cost assignment
      const agents: string[] = problem.agent_ids;
      const tasks: string[] = problem.task_ids;
      const costs: number[][] = problem.costs;
      const allowed: boolean[][] | undefined = problem.allowed;
      const cap = Math.max(1, Math.floor(Number(problem.agent_capacity ?? 1)));
      const load = new Array<number>(agents.length).fill(0);
      const assignments: Record<string, string> = {};
      let total = 0;
      let okAll = true;
      for (let ti = 0; ti < tasks.length; ti++) {
        let bestAi = -1;
        let bestC = Infinity;
        for (let ai = 0; ai < agents.length; ai++) {
          const ok = !allowed || !allowed[ai] || allowed[ai][ti] !== false;
          if (ok && load[ai] < cap && Number(costs[ai][ti]) < bestC) {
            bestC = Number(costs[ai][ti]);
            bestAi = ai;
          }
        }
        if (bestAi < 0) {
          okAll = false;
          break;
        }
        load[bestAi] += 1;
        assignments[tasks[ti]] = agents[bestAi];
        total += bestC;
      }
      if (okAll) {
        solution = { assignments, objective: total };
        status = "FEASIBLE";
      } else {
        status = "UNKNOWN";
        reason = "greedy_stuck";
      }
    }
  } else {
    if (solver === "bnb-exact" || solver === "cp-sat") {
      const res = jobshopBranchAndBound(problem, deadlineMs);
      solution = { schedule: res.schedule, objective: res.objective };
      status = res.proven ? "OPTIMAL" : "FEASIBLE";
      bound = res.proven ? res.objective : null;
      cert = res.proven ? "EXACT_BNB_OPTIMAL" : "HEURISTIC_TIME_LIMITED";
      if (!res.proven) reason = "size_or_budget_limit";
    } else if (solver === "lpt-dispatch") {
      solution = jobshopDispatch(problem, "lpt");
      status = "FEASIBLE";
    } else if (solver === "local-search-swap") {
      const a = jobshopDispatch(problem, "spt");
      const b = jobshopDispatch(problem, "lpt");
      solution = a.objective <= b.objective ? a : b;
      status = "FEASIBLE";
    } else {
      solution = jobshopDispatch(problem, "spt");
      status = "FEASIBLE";
    }
  }

  let valid = false;
  let violations: string[] = [];
  let objective: number | null = null;
  if (solution) {
    const check = runVerifier(ptype, problem, solution);
    valid = check.ok;
    violations = check.violations;
    objective = check.recomputed_objective ?? null;
    if (!valid) {
      status = "INVALID_SOLUTION";
      cert = null;
    }
  }

  const gap =
    objective !== null && bound !== null && Math.abs(objective) > 1e-9
      ? Number((Math.abs(objective - bound) / Math.abs(objective)).toFixed(6))
      : objective !== null && bound !== null
        ? 0
        : null;

  return {
    solver,
    status,
    objective,
    bound,
    gap,
    solve_seconds: Number(((Date.now() - started) / 1000).toFixed(4)),
    termination_reason: reason,
    certificate: cert,
    valid,
    violations,
    allocated_budget_seconds: allocated,
    solution,
  };
}

export function runOracle(ptype: ProblemType, problem: Record<string, any>) {
  if (ptype === "knapsack") {
    const items = problem.items;
    if (items.length > 18) throw new Error("Knapsack oracle capped at 18 items (2^18 enumerations).");
    const cap = Number(problem.capacity);
    let bestV = -1;
    let bestSel: string[] = [];
    const total = 1 << items.length;
    for (let mask = 0; mask < total; mask++) {
      let w = 0;
      let v = 0;
      for (let i = 0; i < items.length; i++) {
        if ((mask >> i) & 1) {
          w += Number(items[i].weight);
          v += Number(items[i].value);
        }
      }
      if (w <= cap && v > bestV) {
        bestV = v;
        bestSel = items.filter((_: any, i: number) => (mask >> i) & 1).map((it: any) => String(it.id));
      }
    }
    return { status: "OPTIMAL", objective: bestV, selected: bestSel, enumerations: total };
  }
  if (ptype === "assignment") {
    const agents: string[] = problem.agent_ids;
    const tasks: string[] = problem.task_ids;
    if (Math.max(agents.length, tasks.length) > 8) throw new Error("Assignment oracle capped at size 8 (8! permutations).");
    const costs: number[][] = problem.costs;
    const allowed: boolean[][] | undefined = problem.allowed;
    const cap = Math.max(1, Math.floor(Number(problem.agent_capacity ?? 1)));
    const load = new Array<number>(agents.length).fill(0);
    let best = Infinity;
    let bestMap: Record<string, string> | null = null;
    const cur: number[] = new Array(tasks.length);
    let evals = 0;
    const dfs = (ti: number, sum: number) => {
      if (ti === tasks.length) {
        evals++;
        if (sum < best) {
          best = sum;
          bestMap = {};
          for (let i = 0; i < tasks.length; i++) bestMap[tasks[i]] = agents[cur[i]];
        }
        return;
      }
      for (let ai = 0; ai < agents.length; ai++) {
        const ok = !allowed || !allowed[ai] || allowed[ai][ti] !== false;
        if (ok && load[ai] < cap) {
          load[ai]++;
          cur[ti] = ai;
          dfs(ti + 1, sum + Number(costs[ai][ti]));
          load[ai]--;
        }
      }
    };
    dfs(0, 0);
    return bestMap
      ? { status: "OPTIMAL", objective: best, assignments: bestMap, enumerations: evals }
      : { status: "PROVEN_INFEASIBLE", objective: null, enumerations: evals };
  }
  const totalOps = problem.jobs.reduce((s: number, j: any) => s + j.operations.length, 0);
  if (totalOps > 10) throw new Error("Job-shop oracle capped at 10 operations.");
  const res = jobshopBranchAndBound(problem, Date.now() + 3000);
  return { status: res.proven ? "OPTIMAL" : "UNKNOWN", objective: res.objective, schedule: res.schedule };
}

export async function runSolveStrategy(
  ptype: ProblemType,
  problem: Record<string, any>,
  strategy: "fixed-single" | "fixed-portfolio" | "adaptive",
  budgetSeconds: number,
) {
  const started = Date.now();
  const digest = await digestProblem(problem);
  const sense = ptype === "knapsack" ? "max" : "min";
  const all = availableAlgorithms(ptype);
  const plan =
    strategy === "fixed-single"
      ? [all[0]]
      : strategy === "fixed-portfolio"
        ? all
        : ptype === "assignment"
          ? ["hungarian"]
          : ptype === "knapsack"
            ? ["dp-exact", "greedy-ratio"]
            : ["bnb-exact", "spt-dispatch", "lpt-dispatch"];

  const entries: SolverEntry[] = [];
  const trace: Array<Record<string, any>> = [];
  let best: { solver: string; objective: number } | null = null;
  let stopReason = "plan_completed";

  for (const solver of plan) {
    const remaining = Math.max(0.05, budgetSeconds - (Date.now() - started) / 1000);
    if (Date.now() - started >= budgetSeconds * 1000) {
      stopReason = "budget_exhausted";
      break;
    }
    const entry = runSolver(ptype, problem, solver, remaining);
    entries.push(entry);
    const improved =
      entry.valid &&
      entry.objective !== null &&
      (!best || (sense === "max" ? entry.objective > best.objective : entry.objective < best.objective));
    if (improved && entry.objective !== null) {
      best = { solver: entry.solver, objective: entry.objective };
    }
    trace.push({
      step: "solve",
      solver: entry.solver,
      status: entry.status,
      objective: entry.objective,
      valid: entry.valid,
      improved,
      slice_seconds: entry.solve_seconds,
      problem_type: ptype,
    });
    if (strategy === "adaptive" && (entry.status === "OPTIMAL" || entry.status === "PROVEN_INFEASIBLE")) {
      stopReason = "proven";
      break;
    }
  }

  return {
    problem_type: ptype,
    problem_digest: digest,
    strategy,
    stop_reason: stopReason,
    entries,
    best,
    trace,
    features: {
      size:
        ptype === "knapsack"
          ? problem.items.length
          : ptype === "assignment"
            ? Math.max(problem.agent_ids.length, problem.task_ids.length)
            : problem.jobs.reduce((s: number, j: any) => s + j.operations.length, 0),
    },
    total_seconds: Number(((Date.now() - started) / 1000).toFixed(4)),
  };
}
