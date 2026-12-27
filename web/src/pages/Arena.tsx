import { useMemo, useState } from "react";
import { ArenaBarChart } from "../components/Charts";
import { Pill } from "../components/ui";
import { useLang } from "../lib/i18n";

type Mode = "benchmark" | "portfolio";
type PType = "knapsack" | "assignment" | "jobshop";

const ALGOS: Record<PType, string[]> = {
  knapsack: ["dp-exact", "greedy-ratio", "local-search"],
  assignment: ["hungarian", "greedy-min"],
  jobshop: ["bnb-exact", "spt-dispatch", "lpt-dispatch", "local-search-swap"],
};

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
    agent_ids: ["alpha", "beta", "gamma", "delta"],
    task_ids: ["clean", "label", "train", "audit"],
    costs: [[4, 6, 9, 7], [5, 3, 8, 6], [7, 5, 4, 8], [6, 8, 5, 3]],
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

export function ArenaPage() {
  const { lang } = useLang();
  const isZh = lang === "zh";
  const [ptype, setPtype] = useState<PType>("knapsack");
  const [mode, setMode] = useState<Mode>("benchmark");
  const [payloadText, setPayloadText] = useState(() => JSON.stringify(EXAMPLES.knapsack, null, 2));
  const [budgetSec, setBudgetSec] = useState(6);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parsed = useMemo(() => {
    try { return JSON.parse(payloadText); } catch { return null; }
  }, [payloadText]);

  const selectType = (next: PType) => {
    setPtype(next);
    setPayloadText(JSON.stringify(EXAMPLES[next], null, 2));
    setData(null);
    setError(null);
  };

  async function runArena() {
    if (!parsed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/arena", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ problem: parsed, mode, algorithms: ALGOS[ptype], budget: { max_wall_seconds: budgetSec } }),
      });
      const json = await res.json();
      setData(json);
      if (!json.ok) setError(json.error ?? "Arena failed");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const scenarioSummary =
    ptype === "knapsack"
      ? isZh ? "6 项备选科研资源 · 总预算容量 25 · 对比精确动态规划、性价比贪心与局部搜索。" : "6 candidate lab resources · capacity 25 · Exact DP vs. greedy ratio vs. local search."
      : ptype === "assignment"
        ? isZh ? "4 位成员 × 4 项任务 · 1v1 成本最小化 · 对比 O(n³) 匈牙利精确解与贪心。" : "4 agents × 4 tasks · 1-to-1 cost minimization · Exact O(n³) Hungarian vs. greedy."
        : isZh ? "3 个工件 × 3 台机器 · 含工序顺序与互斥 · 对比分支定界、SPT/LPT 派工与邻域交换。" : "3 jobs × 3 machines · precedence & no-overlap · Exact BnB vs. SPT/LPT vs. local swap.";

  return (
    <div className="om-stack">
      <div className="om-page-head">
        <div>
          <div className="om-idx-kicker">{isZh ? "公平预算对比" : "Equal-Budget Evaluation"}</div>
          <h1>{isZh ? "算法对比竞技场" : "Algorithm Arena"}</h1>
          <p>
            {isZh
              ? "无需编写代码：直接对比精确算法与启发式在同一实例上的最优性、证明状态与耗时，非法解绝不能胜出。"
              : "Compare exact and heuristic solvers head-to-head on objective quality, proof certificates, and runtime. Invalid solutions can never win."}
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

      <div className="om-grid-2">
        <div className="om-card om-stack" style={{ gap: 16 }}>
          <div className="om-seg-bar" role="group">
            <button type="button" className={mode === "benchmark" ? "active" : ""} onClick={() => setMode("benchmark")}>
              {isZh ? "等额基准评测" : "Benchmark (equal budget)"}
            </button>
            <button type="button" className={mode === "portfolio" ? "active" : ""} onClick={() => setMode("portfolio")}>
              {isZh ? "共享预算组合" : "Portfolio (shared budget)"}
            </button>
          </div>

          <div className="om-callout">
            <strong>{isZh ? "当前对比场景：" : "Active scenario: "}</strong>{scenarioSummary}
            <div className="om-visual-legend" style={{ marginTop: 10 }}>
              {ALGOS[ptype].map((a) => (
                <span key={a} className="om-item-chip om-mono">{a}</span>
              ))}
            </div>
          </div>

          <label className="om-field">
            <span>{isZh ? `总预算：${budgetSec}s` : `Total budget: ${budgetSec}s`}</span>
            <input type="range" min={1} max={15} value={budgetSec} onChange={(e) => setBudgetSec(Number(e.target.value))} />
          </label>

          <button type="button" className="om-btn om-btn-primary" disabled={!parsed || busy} onClick={runArena}>
            {busy ? (isZh ? "评测中…" : "Running…") : isZh ? "运行算法对比 ▶" : "Run Arena ▶"}
          </button>

          <details className="om-details">
            <summary>{isZh ? "展开编辑原始 JSON 数据（可选）" : "Edit raw JSON data (optional)"}</summary>
            <textarea className="om-textarea" value={payloadText} onChange={(e) => setPayloadText(e.target.value)} spellCheck={false} style={{ marginTop: 8 }} />
          </details>
          {error && <div className="om-callout danger">{error}</div>}
        </div>

        <div className="om-stack" style={{ gap: 16 }}>
          {!data && (
            <div className="om-card om-callout">
              {isZh
                ? "点击“运行算法对比”即可生成各算法目标值柱状图与证明状态对照表；只有通过独立验证的解才有资格参与排名。"
                : "Click Run Arena to generate objective bars and proof-certificate rows. Only independently verified solutions are ranked."}
            </div>
          )}
          {data?.entries && (
            <div className="om-card om-stack" style={{ gap: 14 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <strong>{isZh ? "优胜者" : "Winner"}</strong>
                {data.best && <Pill text={`${data.best.solver} · ${data.best.objective}`} tone="ok" dot />}
                <span className="om-mono" style={{ fontSize: 11.5, color: "var(--muted)" }}>
                  {((data.total_seconds || 0) * 1000).toFixed(2)} ms
                </span>
              </div>
              <ArenaBarChart entries={data.entries} sense={ptype === "knapsack" ? "max" : "min"} lang={lang} />
              <div className="om-table-wrap">
                <table className="om-table">
                  <thead>
                    <tr>
                      <th>{isZh ? "算法" : "Solver"}</th>
                      <th>{isZh ? "状态" : "Status"}</th>
                      <th>{isZh ? "目标值" : "Objective"}</th>
                      <th>{isZh ? "证明证书" : "Certificate"}</th>
                      <th>{isZh ? "耗时" : "Time"}</th>
                      <th>{isZh ? "验证" : "Valid"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.entries.map((e: any) => (
                      <tr key={e.solver}>
                        <td className="om-mono">{e.solver}</td>
                        <td><Pill text={e.status} tone={e.status === "OPTIMAL" ? "ok" : e.valid ? "muted" : "danger"} /></td>
                        <td className="om-mono">{e.objective ?? "—"}</td>
                        <td className="om-mono" style={{ fontSize: 11.5 }}>{e.certificate || "—"}</td>
                        <td className="om-mono">{(e.solve_seconds * 1000).toFixed(2)} ms</td>
                        <td><Pill text={e.valid ? "PASS" : "FAIL"} tone={e.valid ? "ok" : "danger"} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
