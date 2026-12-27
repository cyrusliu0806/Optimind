import { useMemo, useState } from "react";
import { BudgetWaterfall } from "../components/Charts";
import { Pill } from "../components/ui";
import { useLang } from "../lib/i18n";

type PType = "knapsack" | "assignment" | "jobshop";

const EXAMPLES: Record<PType, Record<string, any>> = {
  knapsack: {
    items: [
      { id: "gpu-hour", weight: 12, value: 48 },
      { id: "cryostat", weight: 7, value: 30 },
      { id: "mass-spec", weight: 5, value: 22 },
      { id: "cleanroom", weight: 9, value: 35 },
      { id: "wind-tunnel", weight: 15, value: 52 },
      { id: "centrifuge", weight: 6, value: 24 },
    ],
    capacity: 25,
  },
  assignment: {
    agent_ids: ["a1", "a2", "a3", "a4"],
    task_ids: ["t1", "t2", "t3", "t4"],
    costs: [
      [4, 6, 9, 7],
      [5, 3, 8, 6],
      [7, 5, 4, 8],
      [6, 8, 5, 3],
    ],
    agent_capacity: 1,
  },
  jobshop: {
    machines: ["m1", "m2", "m3"],
    jobs: [
      { id: "j1", operations: [{ id: "o1a", machine: "m1", duration: 5 }, { id: "o1b", machine: "m2", duration: 8 }] },
      { id: "j2", operations: [{ id: "o2a", machine: "m2", duration: 6 }, { id: "o2b", machine: "m3", duration: 4 }] },
      { id: "j3", operations: [{ id: "o3a", machine: "m3", duration: 7 }, { id: "o3b", machine: "m1", duration: 3 }] },
    ],
  },
};

const ALGO_ATLAS = [
  { name: "hungarian", fam: "Assignment", complexity: "O(n³)", guarantee: "OPTIMAL / INFEASIBLE", env: "Edge + Python", en: "Kuhn-Munkres bipartite matching with dummy tasks and big-M blocked-pair penalties.", zh: "Kuhn-Munkres 匈牙利算法，含虚拟任务与大 M 禁配惩罚，可给出精确最优或不可行证明。" },
  { name: "dp-exact", fam: "Knapsack", complexity: "O(n · C)", guarantee: "OPTIMAL", env: "Edge + Python", en: "Exact 0-1 dynamic programming, automatically triggered when DP table cells n×(C+1) stay within cap.", zh: "精确 0-1 动态规划，当状态表规模 n×(C+1) 在安全上限内时自动优先调度并证明全局最优。" },
  { name: "bnb-exact", fam: "Job-Shop", complexity: "Branch & Bound", guarantee: "OPTIMAL (small)", env: "Edge Worker", en: "Exact branch-and-bound schedule search respecting job precedence and machine mutual exclusion.", zh: "边缘端精确分支定界搜索，严格满足工序前后继与机器互斥，用于小规模调度证明最优。" },
  { name: "cp-sat", fam: "All 3 Families", complexity: "SAT + Interval", guarantee: "OPTIMAL / FEASIBLE", env: "Python OR-Tools", en: "Single-threaded OR-Tools CP-SAT with shared deterministic-time ledger for large NP-hard instances.", zh: "单线程 OR-Tools 约束规划/SAT 区间模型，挂载确定性步数账本处理大规模整数规划与排产。" },
  { name: "greedy-ratio", fam: "Knapsack", complexity: "O(n log n)", guarantee: "FEASIBLE seed", env: "Edge + Python", en: "Ranks items by value/weight density to produce an instant valid starting incumbent.", zh: "按价值密度排序的构造式贪心，毫秒级生成合法初始解，但不宣称全局最优。" },
  { name: "spt / lpt-dispatch", fam: "Job-Shop", complexity: "O(ops log ops)", guarantee: "FEASIBLE seed", env: "Edge + Python", en: "Shortest / Longest Processing Time non-delay dispatching rules for fast schedule upper bounds.", zh: "最短/最长工时非延迟派工规则，瞬间构建无撞车可行排程上界。" },
  { name: "local-search", fam: "Knapsack / JSSP", complexity: "Iterative", guarantee: "FEASIBLE refine", env: "Edge + Python", en: "Flip/swap neighborhood search (and adjacent machine-sequence swaps) under leftover budget.", zh: "在剩余预算内对背包子集或机器工序序列做邻域交换优化，持续压低目标值。" },
  { name: "oracle-brute", fam: "Cross-Check", complexity: "2ⁿ / n!", guarantee: "GOLD PROOF", env: "Edge + Python", en: "Independent enumerator capped at n≤18 (Knapsack), n≤8 (Assignment), ≤10 ops (Job-Shop).", zh: "独立暴力穷举对账层（背包 n≤18、指派 n≤8、调度 ≤10 工序），专用于交叉核验求解器。" },
  { name: "stateless-verifier", fam: "Audit Gate", complexity: "O(|instance|)", guarantee: "ZERO-TRUST", env: "Edge + Python", en: "Recomputes every constraint and objective from raw data; zero access to solver internals.", zh: "零信任无状态验证器：脱离求解器从原始数据复算全部约束与目标和，拦截任何虚报与违约。" },
];

interface TraceStep {
  step: string;
  solver?: string;
  reason?: string;
  slice_seconds?: number;
  status?: string;
  objective?: number | null;
  termination_reason?: string;
}

interface Report {
  ok: boolean;
  error?: string;
  strategy?: string;
  problem_type?: string;
  stop_reason?: string;
  best?: { solver: string; objective: number } | null;
  trace?: TraceStep[];
  features?: Record<string, unknown>;
  total_seconds?: number;
}

export function AgentIQPage() {
  const { lang } = useLang();
  const isZh = lang === "zh";
  const [ptype, setPtype] = useState<PType>("knapsack");
  const [payloadText, setPayloadText] = useState(() => JSON.stringify(EXAMPLES.knapsack, null, 2));
  const [budgetSec, setBudgetSec] = useState(8);
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parsed = useMemo(() => {
    try { return JSON.parse(payloadText); } catch { return null; }
  }, [payloadText]);

  const stopLabel = (code?: string) => {
    if (!code) return "—";
    if (isZh) {
      return ({
        proven: "已获最优证明，提前终止",
        optimal_proved: "已获最优证明，提前终止",
        budget_exhausted: "共享预算耗尽",
        agent_step_budget: "达到调度步数上限",
        plan_completed: "自适应计划执行完毕",
      } as Record<string, string>)[code] ?? code;
    }
    return ({
      proven: "Optimality proved — stopped early",
      optimal_proved: "Optimality proved — stopped early",
      budget_exhausted: "Shared budget exhausted",
      agent_step_budget: "Step limit reached",
      plan_completed: "Adaptive plan completed",
    } as Record<string, string>)[code] ?? code;
  };

  function selectType(next: PType) {
    setPtype(next);
    setPayloadText(JSON.stringify(EXAMPLES[next], null, 2));
    setData(null);
    setError(null);
  }

  async function run() {
    if (!parsed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/solve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ problem: parsed, budget: { max_wall_seconds: budgetSec }, strategy: "adaptive" }),
      });
      const json = await res.json();
      setData(json);
      if (!json.ok) setError(json.error ?? "Run failed");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const ruleCards = isZh
    ? [
        { k: "knapsack" as const, title: "预算背包路由", desc: "检查 DP 状态表 n×(C+1)，可控时直接走精确 DP 证明最优，无需盲搜。" },
        { k: "assignment" as const, title: "指派匹配路由", desc: "识别二分图成本矩阵后直达 O(n³) 匈牙利算法（确认集 938× 提速来源）。" },
        { k: "jobshop" as const, title: "车间调度路由", desc: "先派工建可行上界，再交精确搜索；18×18 高难下切片稀释的局限已公开。" },
      ]
    : [
        { k: "knapsack" as const, title: "Knapsack Rule", desc: "Checks DP cell count n×(C+1); dispatches Exact DP when within cap." },
        { k: "assignment" as const, title: "Assignment Rule", desc: "Dispatches O(n³) Hungarian immediately — driving the 938× confirm speedup." },
        { k: "jobshop" as const, title: "Job-Shop Rule", desc: "Seeds with dispatching then exact search. Hard 18×18 loss disclosed openly." },
      ];

  return (
    <div className="om-stack">
      <div className="om-page-head">
        <div>
          <div className="om-idx-kicker">{isZh ? "算法图谱与可复现路由" : "Algorithm Atlas & Routing"}</div>
          <h1>{isZh ? "算法图谱与路由透视" : "Algorithm Atlas & Router"}</h1>
          <p>
            {isZh
              ? "完整公开我们实际使用的每一种求解算法、时间复杂度、证明等级与运行环境——路由不是大模型猜，而是完全可审计的特征规则引擎。"
              : "Every solver algorithm, Big-O bound, proof tier, and runtime environment used by Optimind — transparently routed by deterministic features."}
          </p>
        </div>
        <div className="om-seg-bar" role="tablist">
          {(["knapsack", "assignment", "jobshop"] as PType[]).map((t) => (
            <button key={t} type="button" className={ptype === t ? "active" : ""} onClick={() => selectType(t)}>
              {t === "knapsack" ? (isZh ? "背包" : "Knapsack") : t === "assignment" ? (isZh ? "指派" : "Assignment") : (isZh ? "车间调度" : "Job-Shop")}
            </button>
          ))}
        </div>
      </div>

      {/* Live interactive router */}
      <div className="om-grid-3">
        {ruleCards.map((c) => (
          <button key={c.k} type="button" className={`om-preset-btn ${ptype === c.k ? "active" : ""}`.trim()} onClick={() => selectType(c.k)}>
            <strong>{c.title}</strong>
            {c.desc}
          </button>
        ))}
      </div>

      <div className="om-grid-2">
        <div className="om-card om-stack" style={{ gap: 14 }}>
          <strong style={{ fontSize: 14 }}>{isZh ? "实时路由轨迹演示" : "Live Router Trace"}</strong>
          <label className="om-field">
            <span>{isZh ? `共享总预算：${budgetSec}s` : `Shared budget: ${budgetSec}s`}</span>
            <input type="range" min={1} max={30} value={budgetSec} onChange={(e) => setBudgetSec(Number(e.target.value))} />
          </label>
          <button type="button" className="om-btn om-btn-primary" disabled={!parsed || busy} onClick={run}>
            {busy ? (isZh ? "执行路由中…" : "Routing…") : isZh ? "演示自适应路由 ▶" : "Trace Adaptive Router ▶"}
          </button>
          <details className="om-details">
            <summary>{isZh ? "查看 / 修改原始实例 JSON（可选）" : "Inspect / edit raw JSON (optional)"}</summary>
            <textarea className="om-textarea" value={payloadText} onChange={(e) => setPayloadText(e.target.value)} spellCheck={false} style={{ marginTop: 8 }} />
          </details>
          {error && <div className="om-callout danger">{error}</div>}
        </div>

        <div className="om-stack" style={{ gap: 16 }}>
          {!data?.ok && (
            <div className="om-card om-callout">
              {isZh
                ? "点击“演示自适应路由”查看特征标签、耗时瀑布图与逐步决策依据。"
                : "Click Trace Adaptive Router to inspect extracted features, the execution waterfall, and step-by-step routing reasons."}
            </div>
          )}

          {data?.ok && (
            <div className="om-card om-stack" style={{ gap: 16 }}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <Pill text={data.strategy || "adaptive"} tone="ok" dot />
                <Pill text={stopLabel(data.stop_reason)} tone="muted" />
                {data.best && <Pill text={`${data.best.solver} · ${data.best.objective}`} tone="ok" />}
                <span className="om-mono" style={{ fontSize: 11.5, color: "var(--muted)" }}>
                  {((data.total_seconds ?? 0) * 1000).toFixed(2)} ms
                </span>
              </div>

              {data.features && Object.keys(data.features).length > 0 && (
                <div className="om-stack" style={{ gap: 8 }}>
                  <strong style={{ fontSize: 13.5 }}>{isZh ? "提取的实例特征" : "Extracted Instance Features"}</strong>
                  <div className="om-visual-legend" style={{ marginTop: 0 }}>
                    {Object.entries(data.features).map(([k, v]) => (
                      <span key={k} className="om-item-chip om-mono"><b>{k}</b>={String(v)}</span>
                    ))}
                  </div>
                </div>
              )}

              <BudgetWaterfall trace={data.trace ?? []} lang={lang} />

              <div className="om-table-wrap">
                <table className="om-table">
                  <thead>
                    <tr>
                      <th>{isZh ? "步骤" : "Step"}</th>
                      <th>{isZh ? "算法" : "Solver"}</th>
                      <th>{isZh ? "状态" : "Status"}</th>
                      <th>{isZh ? "目标值" : "Obj"}</th>
                      <th>{isZh ? "耗时" : "Slice"}</th>
                      <th>{isZh ? "决策依据" : "Reason"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.trace ?? []).map((s, i) => (
                      <tr key={i}>
                        <td className="om-mono">{s.step}</td>
                        <td className="om-mono">{s.solver ?? "—"}</td>
                        <td>{s.status ? <Pill text={s.status} tone={s.status === "OPTIMAL" ? "ok" : s.status === "FEASIBLE" ? "muted" : "warn"} /> : "—"}</td>
                        <td className="om-mono">{s.objective ?? "—"}</td>
                        <td className="om-mono">{s.slice_seconds != null ? `${(s.slice_seconds * 1000).toFixed(2)} ms` : "—"}</td>
                        <td style={{ fontSize: 12.5 }}>{s.reason ?? s.termination_reason ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Complete Algorithm Atlas */}
      <section className="om-section-rule">
        <div className="om-section-head">
          <div>
            <div className="om-idx-kicker">{isZh ? "内置算法全清单" : "Complete Solver Registry"}</div>
            <h2 className="om-section-h">{isZh ? "我们到底用了哪些算法？复杂度与证明边界一览" : "Every Algorithm, Complexity & Proof Guarantee"}</h2>
          </div>
        </div>
        <div className="om-algo-grid">
          {ALGO_ATLAS.map((a) => (
            <div className="om-algo-card" key={a.name}>
              <div className="om-algo-card-top">
                <strong className="om-mono" style={{ fontSize: 13 }}>{a.name}</strong>
                <Pill text={a.complexity} tone={a.guarantee.includes("OPTIMAL") || a.guarantee.includes("ZERO") || a.guarantee.includes("GOLD") ? "ok" : "muted"} />
              </div>
              <p>{isZh ? a.zh : a.en}</p>
              <div className="om-algo-meta">{a.fam} · {a.guarantee} · {a.env}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
