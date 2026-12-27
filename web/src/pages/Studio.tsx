import { useEffect, useState } from "react";
import { SolutionVisual } from "../components/SolutionVisual";
import { Pill } from "../components/ui";
import { useLang } from "../lib/i18n";

type ProblemType = "knapsack" | "assignment" | "jobshop";
type Strategy = "adaptive" | "fixed-portfolio" | "fixed-single";
type InputTab = "form" | "prompt" | "json";

interface KnapsackItem { id: string; weight: number; value: number }
interface JobOp { id: string; machine: string; duration: number }
interface JobRow { id: string; operations: JobOp[] }

interface Entry {
  solver: string;
  status: string;
  objective: number | null;
  bound: number | null;
  solve_seconds: number;
  valid: boolean;
  violations: string[];
  solution?: Record<string, any> | null;
}

interface SolveReport {
  ok: boolean;
  error?: string;
  problem_type?: string;
  problem_digest?: string;
  entries?: Entry[];
  best?: { solver: string; objective: number } | null;
  total_seconds?: number;
}

const DEFAULT_KNAPSACK = {
  capacity: 25,
  items: [
    { id: "gpu-hour", weight: 12, value: 48 },
    { id: "cryostat", weight: 7, value: 30 },
    { id: "mass-spec", weight: 5, value: 22 },
    { id: "cleanroom", weight: 9, value: 35 },
    { id: "microscope", weight: 4, value: 16 },
    { id: "sequencer", weight: 3, value: 13 },
  ] as KnapsackItem[],
};

const DEFAULT_ASSIGNMENT = {
  agent_ids: ["alpha", "beta", "gamma", "delta"],
  task_ids: ["clean", "label", "train", "audit"],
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
};

const DEFAULT_JOBSHOP = {
  machines: ["m1", "m2", "m3"],
  jobs: [
    { id: "job-A", operations: [{ id: "A1", machine: "m1", duration: 4 }, { id: "A2", machine: "m2", duration: 6 }, { id: "A3", machine: "m3", duration: 3 }] },
    { id: "job-B", operations: [{ id: "B1", machine: "m2", duration: 5 }, { id: "B2", machine: "m3", duration: 4 }, { id: "B3", machine: "m1", duration: 2 }] },
    { id: "job-C", operations: [{ id: "C1", machine: "m3", duration: 3 }, { id: "C2", machine: "m1", duration: 5 }, { id: "C3", machine: "m2", duration: 4 }] },
  ] as JobRow[],
};

const HUA_TEA_JOBSHOP = {
  machines: ["stove", "sink", "hands"],
  jobs: [
    {
      id: "kettle-line",
      operations: [
        { id: "wash-kettle", machine: "sink", duration: 1 },
        { id: "boil-water", machine: "stove", duration: 15 },
      ],
    },
    {
      id: "tea-prep",
      operations: [
        { id: "wash-teapot", machine: "sink", duration: 1 },
        { id: "wash-cups", machine: "sink", duration: 2 },
        { id: "fetch-tea", machine: "hands", duration: 1 },
      ],
    },
  ],
};

const INFEASIBLE_ASSIGN = {
  agent_ids: ["team-1", "team-2"],
  task_ids: ["site-A", "site-B", "site-C"],
  costs: [[3, 5, 2], [4, 1, 6]],
  allowed: [[true, true, true], [true, true, true]],
  agent_capacity: 1,
};

const toneOf = (s: string): "ok" | "muted" | "warn" | "danger" =>
  s === "OPTIMAL" ? "ok" : s === "FEASIBLE" ? "muted" : s === "UNKNOWN" || s === "TIMEOUT" ? "warn" : "danger";

export function StudioPage({
  initialType = "knapsack",
  onOpenAI,
}: {
  initialType?: ProblemType;
  onOpenAI?: (prompt: string) => void;
}) {
  const { lang } = useLang();
  const isZh = lang === "zh";

  const [activePreset, setActivePreset] = useState<string>(initialType);
  const [ptype, setPtype] = useState<ProblemType>(initialType);
  const [inputTab, setInputTab] = useState<InputTab>("form");

  // Structured visual states — zero JSON typing needed!
  const [kCap, setKCap] = useState(DEFAULT_KNAPSACK.capacity);
  const [kItems, setKItems] = useState<KnapsackItem[]>(DEFAULT_KNAPSACK.items);

  const [aAgents, setAAgents] = useState<string[]>(DEFAULT_ASSIGNMENT.agent_ids);
  const [aTasks, setATasks] = useState<string[]>(DEFAULT_ASSIGNMENT.task_ids);
  const [aCosts, setACosts] = useState<number[][]>(DEFAULT_ASSIGNMENT.costs);
  const [aAllowed, setAAllowed] = useState<boolean[][]>(DEFAULT_ASSIGNMENT.allowed);
  const [aCap, setACap] = useState(DEFAULT_ASSIGNMENT.agent_capacity);

  const [jMachines, setJMachines] = useState<string[]>(DEFAULT_JOBSHOP.machines);
  const [jJobs, setJJobs] = useState<JobRow[]>(DEFAULT_JOBSHOP.jobs);

  const [nlText, setNlText] = useState(
    isZh
      ? "我有 30 单位预算，可选任务 A(耗12, 值55)、B(耗10, 值45)、C(耗8, 值40)、D(耗7, 值32)，请最大化总收益。"
      : "Budget is 30. Choose tasks from A (cost 12, value 55), B (cost 10, value 45), C (cost 8, value 40), D (cost 7, value 32) to maximize total value.",
  );
  const [rawJson, setRawJson] = useState("");
  const [strategy, setStrategy] = useState<Strategy>("adaptive");
  const [budgetSec, setBudgetSec] = useState(5);
  const [report, setReport] = useState<SolveReport | null>(null);
  const [activePayload, setActivePayload] = useState<Record<string, any> | null>(null);
  const [oracle, setOracle] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const currentFormPayload = (): Record<string, any> => {
    if (ptype === "knapsack") return { items: kItems, capacity: Math.max(1, Number(kCap) || 1) };
    if (ptype === "assignment") return { agent_ids: aAgents, task_ids: aTasks, costs: aCosts, allowed: aAllowed, agent_capacity: Math.max(1, Number(aCap) || 1) };
    return { machines: jMachines, jobs: jJobs };
  };

  useEffect(() => {
    setRawJson(JSON.stringify(currentFormPayload(), null, 2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ptype, kCap, kItems, aAgents, aTasks, aCosts, aAllowed, aCap, jMachines, jJobs]);

  const loadPreset = (key: "knapsack" | "assignment" | "jobshop" | "infeasible" | "hua-tea") => {
    setActivePreset(key);
    setReport(null);
    setOracle(null);
    setError(null);
    setInputTab("form");
    if (key === "knapsack") {
      setPtype("knapsack");
      setKCap(DEFAULT_KNAPSACK.capacity);
      setKItems(DEFAULT_KNAPSACK.items.map((x) => ({ ...x })));
    } else if (key === "assignment") {
      setPtype("assignment");
      setAAgents([...DEFAULT_ASSIGNMENT.agent_ids]);
      setATasks([...DEFAULT_ASSIGNMENT.task_ids]);
      setACosts(DEFAULT_ASSIGNMENT.costs.map((r) => [...r]));
      setAAllowed(DEFAULT_ASSIGNMENT.allowed.map((r) => [...r]));
      setACap(1);
    } else if (key === "infeasible") {
      setPtype("assignment");
      setAAgents([...INFEASIBLE_ASSIGN.agent_ids]);
      setATasks([...INFEASIBLE_ASSIGN.task_ids]);
      setACosts(INFEASIBLE_ASSIGN.costs.map((r) => [...r]));
      setAAllowed(INFEASIBLE_ASSIGN.allowed.map((r) => [...r]));
      setACap(1);
    } else if (key === "hua-tea") {
      setPtype("jobshop");
      setJMachines([...HUA_TEA_JOBSHOP.machines]);
      setJJobs(HUA_TEA_JOBSHOP.jobs.map((j) => ({ id: j.id, operations: j.operations.map((o) => ({ ...o })) })));
    } else {
      setPtype("jobshop");
      setJMachines([...DEFAULT_JOBSHOP.machines]);
      setJJobs(DEFAULT_JOBSHOP.jobs.map((j) => ({ id: j.id, operations: j.operations.map((o) => ({ ...o })) })));
    }
  };

  async function runSolve() {
    if (busy) return;
    if (inputTab === "prompt") {
      onOpenAI?.(nlText);
      return;
    }
    setBusy(true);
    setError(null);
    setOracle(null);
    try {
      const problem = inputTab === "json" ? JSON.parse(rawJson) : currentFormPayload();
      setActivePayload(problem);
      const res = await fetch("/api/solve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ problem, strategy, budget: { max_wall_seconds: budgetSec } }),
      });
      const json = (await res.json()) as SolveReport;
      setReport(json);
      if (!json.ok) setError(json.error ?? "Solve failed");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function runOracleCheck() {
    if (busy || inputTab === "prompt") return;
    setBusy(true);
    setError(null);
    try {
      const problem = inputTab === "json" ? JSON.parse(rawJson) : currentFormPayload();
      const res = await fetch("/api/oracle", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ problem }),
      });
      const json = await res.json();
      if (!json.ok) setError(json.error ?? "Oracle unavailable");
      else setOracle(json.oracle);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function exportBrief() {
    if (!report) return;
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Optimind Decision Brief</title>
<style>body{font-family:system-ui,sans-serif;max-width:780px;margin:40px auto;padding:0 24px;color:#141926;line-height:1.6}
h1{font-family:KaiTi,serif;margin:0 0 6px}table{width:100%;border-collapse:collapse;margin:18px 0}
th,td{border:1px solid #dad7ce;padding:8px 10px;text-align:left;font-size:13px}th{background:#eceae3}
.meta{color:#566075;font-size:12px}</style></head><body>
<h1>Optimind · Decision Brief</h1>
<div class="meta">Problem: ${report.problem_type} · Digest: ${report.problem_digest} · Best: ${report.best?.objective ?? "—"} (${report.best?.solver ?? "none"})</div>
<table><tr><th>Solver</th><th>Status</th><th>Objective</th><th>Bound</th><th>Time</th><th>Verified</th></tr>
${(report.entries || []).map((e) => `<tr><td>${e.solver}</td><td>${e.status}</td><td>${e.objective ?? "—"}</td><td>${e.bound ?? "—"}</td><td>${(e.solve_seconds * 1000).toFixed(2)} ms</td><td>${e.valid ? "PASS" : "FAIL"}</td></tr>`).join("")}
</table><p class="meta">Generated by Optimind independent verification engine.</p></body></html>`;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `optimind-brief-${report.problem_digest?.slice(0, 12) || "run"}.html`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const bestEntry = report?.entries?.find((e) => report.best && e.solver === report.best.solver && e.valid) || null;
  const presets = [
    { key: "knapsack" as const, en: "Cloud & Lab Budget", zh: "算力与设备预算", tag: "knapsack" },
    { key: "assignment" as const, en: "Team Shift Matching", zh: "班次与人员指派", tag: "assignment" },
    { key: "jobshop" as const, en: "3×3 Factory Schedule", zh: "3×3 车间排产", tag: "jobshop" },
    { key: "hua-tea" as const, en: "Hua's Tea Critical Path (1965)", zh: "华罗庚泡茶统筹 (1965)", tag: "jobshop" },
    { key: "infeasible" as const, en: "Infeasible Proof Trap", zh: "不可行证明陷阱", tag: "assignment" },
  ];

  return (
    <div className="om-stack">
      <div className="om-page-head">
        <div>
          <div className="om-idx-kicker">{isZh ? "可视化建模" : "Visual Optimization Builder"}</div>
          <h1>{isZh ? "求解工作台" : "Optimization Studio"}</h1>
          <p>
            {isZh
              ? "像操作电子表格一样修改预算、成本、禁配或工序时长；也可以切到“一句话描述”交由 AI 助手理解。开发者 JSON 默认收起。"
              : "Edit budgets, costs, blocked pairs, and durations like a spreadsheet — or switch to One Sentence for plain-language modeling. Raw JSON is optional."}
          </p>
        </div>
        {report && (
          <button type="button" className="om-btn" onClick={exportBrief}>
            {isZh ? "导出决策简报" : "Export Brief"}
          </button>
        )}
      </div>

      <div className="om-grid-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(185px, 1fr))" }}>
        {presets.map((p) => (
          <button
            key={p.key}
            type="button"
            className={`om-preset-btn ${activePreset === p.key ? "active" : ""}`.trim()}
            onClick={() => loadPreset(p.key)}
          >
            <strong>{isZh ? p.zh : p.en}</strong>
            <span className="om-mono" style={{ color: "var(--muted)", fontSize: 11 }}>{p.tag}</span>
          </button>
        ))}
      </div>

      <div className="om-grid-2">
        <div className="om-card om-stack" style={{ gap: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div className="om-seg-bar" role="tablist">
              <button type="button" className={inputTab === "form" ? "active" : ""} onClick={() => setInputTab("form")}>
                {isZh ? "可视化表格" : "Visual Table"}
              </button>
              <button type="button" className={inputTab === "prompt" ? "active" : ""} onClick={() => setInputTab("prompt")}>
                {isZh ? "一句话指令" : "One Sentence"}
              </button>
              <button type="button" className={inputTab === "json" ? "active" : ""} onClick={() => setInputTab("json")}>
                {isZh ? "开发者 JSON" : "Raw JSON"}
              </button>
            </div>
            <Pill text={ptype} tone="ok" />
          </div>

          {inputTab === "form" && ptype === "knapsack" && (
            <div className="om-stack" style={{ gap: 12 }}>
              <label className="om-field" style={{ maxWidth: 220 }}>
                <span>{isZh ? "总预算 / 容量上限" : "Total Budget / Capacity"}</span>
                <input type="number" min={1} value={kCap} onChange={(e) => setKCap(Number(e.target.value))} />
              </label>
              <div style={{ overflowX: "auto" }}>
                <table className="om-edit-table">
                  <thead>
                    <tr>
                      <th>{isZh ? "名称" : "Item"}</th>
                      <th style={{ width: 78 }}>{isZh ? "耗费" : "Cost"}</th>
                      <th style={{ width: 78 }}>{isZh ? "收益" : "Value"}</th>
                      <th style={{ width: 38 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {kItems.map((it, idx) => (
                      <tr key={idx}>
                        <td>
                          <input
                            className="om-cell-input"
                            value={it.id}
                            onChange={(e) => setKItems(kItems.map((r, i) => (i === idx ? { ...r, id: e.target.value } : r)))}
                          />
                        </td>
                        <td>
                          <input
                            className="om-cell-input"
                            type="number"
                            min={1}
                            value={it.weight}
                            onChange={(e) => setKItems(kItems.map((r, i) => (i === idx ? { ...r, weight: Math.max(1, Number(e.target.value) || 1) } : r)))}
                          />
                        </td>
                        <td>
                          <input
                            className="om-cell-input"
                            type="number"
                            min={0}
                            value={it.value}
                            onChange={(e) => setKItems(kItems.map((r, i) => (i === idx ? { ...r, value: Math.max(0, Number(e.target.value) || 0) } : r)))}
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="om-icon-btn"
                            style={{ width: 30, height: 30, fontSize: 13 }}
                            disabled={kItems.length <= 2}
                            onClick={() => setKItems(kItems.filter((_, i) => i !== idx))}
                            aria-label="Remove item"
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                className="om-btn"
                style={{ alignSelf: "flex-start", height: 32, fontSize: 12 }}
                onClick={() => setKItems([...kItems, { id: `item-${kItems.length + 1}`, weight: 5, value: 20 }])}
              >
                + {isZh ? "新增备选项" : "Add Item"}
              </button>
            </div>
          )}

          {inputTab === "form" && ptype === "assignment" && (
            <div className="om-stack" style={{ gap: 12 }}>
              <label className="om-field" style={{ maxWidth: 200 }}>
                <span>{isZh ? "每人最多承接任务数" : "Max Tasks per Agent"}</span>
                <input type="number" min={1} value={aCap} onChange={(e) => setACap(Math.max(1, Number(e.target.value) || 1))} />
              </label>
              <div style={{ overflowX: "auto" }}>
                <table className="om-edit-table">
                  <thead>
                    <tr>
                      <th />
                      {aTasks.map((t) => <th key={t} className="om-mono" style={{ textAlign: "center" }}>{t}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {aAgents.map((a, ai) => (
                      <tr key={a}>
                        <td className="om-mono" style={{ fontWeight: 600, paddingRight: 8 }}>{a}</td>
                        {aTasks.map((t, ti) => {
                          const ok = aAllowed[ai]?.[ti] !== false;
                          return (
                            <td key={t}>
                              <div style={{ display: "flex", gap: 3 }}>
                                <input
                                  className="om-cell-input"
                                  type="number"
                                  min={0}
                                  disabled={!ok}
                                  value={aCosts[ai][ti]}
                                  onChange={(e) =>
                                    setACosts(aCosts.map((r, rIdx) => (rIdx === ai ? r.map((v, cIdx) => (cIdx === ti ? Number(e.target.value) || 0 : v)) : r)))
                                  }
                                  style={{ width: 52, textAlign: "center", opacity: ok ? 1 : 0.45 }}
                                />
                                <button
                                  type="button"
                                  className={`om-cell-toggle ${ok ? "" : "blocked"}`.trim()}
                                  style={{ width: 26 }}
                                  title={isZh ? "切换允许/禁配" : "Toggle allowed/blocked"}
                                  onClick={() =>
                                    setAAllowed(aAllowed.map((r, rIdx) => (rIdx === ai ? r.map((v, cIdx) => (cIdx === ti ? !v : v)) : r)))
                                  }
                                >
                                  {ok ? "✓" : "×"}
                                </button>
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>
                {isZh ? "提示：点击数字旁的 ✓ / × 即可一键切换禁配约束。" : "Tip: Click ✓ / × next to any cost to toggle a blocked pairing."}
              </span>
            </div>
          )}

          {inputTab === "form" && ptype === "jobshop" && (
            <div className="om-stack" style={{ gap: 10 }}>
              {jJobs.map((job, ji) => (
                <div key={job.id} style={{ border: "1px solid var(--line)", borderRadius: "var(--radius-sm)", padding: "10px 12px", background: "var(--input)" }}>
                  <strong className="om-mono" style={{ fontSize: 12.5 }}>{job.id}</strong>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 8, marginTop: 8 }}>
                    {job.operations.map((op, oi) => (
                      <div key={op.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <span className="om-mono" style={{ fontSize: 11, color: "var(--muted)" }}>{op.id} · {op.machine}</span>
                        <input
                          className="om-cell-input"
                          type="number"
                          min={1}
                          value={op.duration}
                          onChange={(e) =>
                            setJJobs(
                              jJobs.map((jr, jrIdx) =>
                                jrIdx === ji
                                  ? { ...jr, operations: jr.operations.map((o, oIdx) => (oIdx === oi ? { ...o, duration: Math.max(1, Number(e.target.value) || 1) } : o)) }
                                  : jr,
                              ),
                            )
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              <span style={{ fontSize: 12, color: "var(--muted)" }}>
                {isZh ? "调整任意工序时长后点击“执行求解与验证”，右侧甘特图实时重绘。" : "Adjust any duration and re-solve to update the conflict-free Gantt schedule."}
              </span>
            </div>
          )}

          {inputTab === "prompt" && (
            <textarea
              className="om-textarea"
              style={{ fontFamily: "var(--font-body)", fontSize: 14, minHeight: 160 }}
              value={nlText}
              onChange={(e) => setNlText(e.target.value)}
            />
          )}

          {inputTab === "json" && (
            <textarea
              className="om-textarea"
              style={{ minHeight: 240 }}
              value={rawJson}
              onChange={(e) => setRawJson(e.target.value)}
              spellCheck={false}
            />
          )}

          {inputTab !== "prompt" && (
            <div className="om-grid-even" style={{ gap: 12 }}>
              <label className="om-field">
                <span>{isZh ? "调度策略" : "Strategy"}</span>
                <select value={strategy} onChange={(e) => setStrategy(e.target.value as Strategy)}>
                  <option value="adaptive">{isZh ? "自适应路由" : "Adaptive"}</option>
                  <option value="fixed-portfolio">{isZh ? "固定算法组合" : "Fixed Portfolio"}</option>
                  <option value="fixed-single">{isZh ? "单一精确求解" : "Exact Single"}</option>
                </select>
              </label>
              <label className="om-field">
                <span>{isZh ? `预算上限：${budgetSec}s` : `Budget: ${budgetSec}s`}</span>
                <input type="range" min={1} max={15} step={1} value={budgetSec} onChange={(e) => setBudgetSec(Number(e.target.value))} />
              </label>
            </div>
          )}

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="om-btn om-btn-primary" disabled={busy} onClick={runSolve}>
              {inputTab === "prompt"
                ? isZh ? "交给 AI 助手求解 →" : "Send to AI Assistant →"
                : busy ? (isZh ? "求解中…" : "Solving…") : isZh ? "执行求解与验证" : "Solve & Verify"}
            </button>
            {inputTab !== "prompt" && (
              <button type="button" className="om-btn" disabled={busy} onClick={runOracleCheck}>
                {isZh ? "穷举 Oracle 对账" : "Oracle Cross-Check"}
              </button>
            )}
          </div>
          {error && <div className="om-callout danger">{error}</div>}
        </div>

        <div className="om-stack" style={{ gap: 16 }}>
          {!report && !oracle && (
            <div className="om-card om-callout">
              {isZh
                ? "直接修改左侧表格数字并点击“执行求解与验证”，即可实时生成容量装载条、指派成本矩阵或均匀刻度车间甘特图，并附带独立复算验证结果。"
                : "Edit values in the table and click Solve & Verify to render live capacity packing bars, cost-matrix heatmaps, or Gantt schedules with independent proof."}
            </div>
          )}

          {report && (
            <div className="om-card om-stack" style={{ gap: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <strong>{isZh ? "求解与验证结果" : "Verified Result"}</strong>
                  {report.best ? (
                    <Pill text={`${isZh ? "最优" : "Best"}: ${report.best.objective} (${report.best.solver})`} tone="ok" dot />
                  ) : (
                    <Pill text={report.entries?.[0]?.status || "NO SOLUTION"} tone="danger" dot />
                  )}
                </div>
                <span className="om-mono" style={{ fontSize: 11.5, color: "var(--muted)" }}>
                  sha256:{report.problem_digest?.slice(0, 12)} · {((report.total_seconds || 0) * 1000).toFixed(2)} ms
                </span>
              </div>

              {activePreset === "hua-tea" && (
                <div className="om-callout" style={{ fontSize: 12.5 }}>
                  {isZh
                    ? "致敬华罗庚先生 1965 年《统筹方法平话》经典泡茶实例：洗水壶后立即烧水（15 分钟关键路径），同时并行完成洗茶壶、洗茶杯与拿茶叶，总耗时压缩至最短 16 分钟。"
                    : "Inspired by Prof. Hua Luogeng's 1965 classic that brought Operations Research to thousands of factories: boil water immediately after washing the kettle while prepping teapot, cups, and tea leaves in parallel — optimal makespan 16 min."}
                </div>
              )}

              {bestEntry?.solution && (
                <SolutionVisual
                  problemType={report.problem_type || ptype}
                  problem={activePayload || currentFormPayload()}
                  solution={bestEntry.solution}
                  lang={lang}
                />
              )}

              <div className="om-table-wrap">
                <table className="om-table">
                  <thead>
                    <tr>
                      <th>{isZh ? "求解器" : "Solver"}</th>
                      <th>{isZh ? "状态" : "Status"}</th>
                      <th>{isZh ? "目标值" : "Objective"}</th>
                      <th>{isZh ? "界限" : "Bound"}</th>
                      <th>{isZh ? "耗时" : "Time"}</th>
                      <th>{isZh ? "独立验证" : "Verified"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(report.entries || []).map((e) => (
                      <tr key={e.solver}>
                        <td className="om-mono">{e.solver}</td>
                        <td><Pill text={e.status} tone={toneOf(e.status)} /></td>
                        <td className="om-mono">{e.objective ?? "—"}</td>
                        <td className="om-mono">{e.bound ?? "—"}</td>
                        <td className="om-mono">{(e.solve_seconds * 1000).toFixed(2)} ms</td>
                        <td><Pill text={e.valid ? "PASS" : e.status === "PROVEN_INFEASIBLE" ? "PROOF" : "FAIL"} tone={e.valid || e.status === "PROVEN_INFEASIBLE" ? "ok" : "danger"} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {oracle && (
            <div className="om-callout ok">
              <strong>{isZh ? "穷举 Oracle 独立确认：" : "Brute-Force Oracle Confirmation: "}</strong>
              <span className="om-mono">
                status={String(oracle.status)} · objective={String(oracle.objective ?? "null")}
                {oracle.enumerations != null ? ` · enumerations=${oracle.enumerations}` : ""}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
