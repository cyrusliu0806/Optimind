import { useMemo, useState } from "react";
import { SolutionVisual } from "../components/SolutionVisual";
import { Pill } from "../components/ui";
import { useLang } from "../lib/i18n";

type ProblemType = "knapsack" | "assignment" | "jobshop";
type Strategy = "adaptive" | "fixed-portfolio" | "fixed-single";

interface Entry {
  solver: string;
  status: string;
  objective: number | null;
  bound: number | null;
  gap: number | null;
  solve_seconds: number;
  valid: boolean;
  violations: string[];
  certificate?: string | null;
  solution?: Record<string, any> | null;
}

interface SolveReport {
  ok: boolean;
  error?: string;
  problem_type?: string;
  problem_digest?: string;
  entries?: Entry[];
  best?: { solver: string; objective: number } | null;
  stop_reason?: string;
  total_seconds?: number;
}

const PRESETS: Array<{ key: string; type: ProblemType; en: string; zh: string; data: Record<string, any> }> = [
  {
    key: "gpu-budget",
    type: "knapsack",
    en: "GPU & Lab Budget",
    zh: "算力与设备预算",
    data: {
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
  },
  {
    key: "lab-teams",
    type: "assignment",
    en: "Team Assignment",
    zh: "团队任务指派",
    data: {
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
    },
  },
  {
    key: "factory-3x3",
    type: "jobshop",
    en: "3×3 Factory Schedule",
    zh: "3×3 车间排产",
    data: {
      machines: ["m1", "m2", "m3"],
      jobs: [
        { id: "job-A", operations: [{ id: "A1", machine: "m1", duration: 4 }, { id: "A2", machine: "m2", duration: 6 }, { id: "A3", machine: "m3", duration: 3 }] },
        { id: "job-B", operations: [{ id: "B1", machine: "m2", duration: 5 }, { id: "B2", machine: "m3", duration: 4 }, { id: "B3", machine: "m1", duration: 2 }] },
        { id: "job-C", operations: [{ id: "C1", machine: "m3", duration: 3 }, { id: "C2", machine: "m1", duration: 5 }, { id: "C3", machine: "m2", duration: 4 }] },
      ],
    },
  },
  {
    key: "infeasible-trap",
    type: "assignment",
    en: "Infeasible Trap",
    zh: "不可行证明陷阱",
    data: {
      agent_ids: ["a1", "a2"],
      task_ids: ["t1", "t2", "t3"],
      costs: [[3, 5, 2], [4, 1, 6]],
      agent_capacity: 1,
    },
  },
];

const toneOf = (s: string): "ok" | "muted" | "warn" | "danger" =>
  s === "OPTIMAL" ? "ok" : s === "FEASIBLE" ? "muted" : s === "UNKNOWN" || s === "TIMEOUT" ? "warn" : "danger";

export function StudioPage({ initialType = "knapsack" }: { initialType?: ProblemType }) {
  const { lang } = useLang();
  const isZh = lang === "zh";
  const initialPreset = PRESETS.find((p) => p.type === initialType) || PRESETS[0];

  const [activeKey, setActiveKey] = useState(initialPreset.key);
  const [ptype, setPtype] = useState<ProblemType>(initialPreset.type);
  const [payloadText, setPayloadText] = useState(() => JSON.stringify(initialPreset.data, null, 2));
  const [strategy, setStrategy] = useState<Strategy>("adaptive");
  const [budgetSec, setBudgetSec] = useState(5);
  const [report, setReport] = useState<SolveReport | null>(null);
  const [oracle, setOracle] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parsedObj = useMemo(() => {
    try {
      return JSON.parse(payloadText) as Record<string, any>;
    } catch {
      return null;
    }
  }, [payloadText]);

  const loadPreset = (preset: (typeof PRESETS)[number]) => {
    setActiveKey(preset.key);
    setPtype(preset.type);
    setPayloadText(JSON.stringify(preset.data, null, 2));
    setReport(null);
    setOracle(null);
    setError(null);
  };

  async function runSolve() {
    if (!parsedObj || busy) return;
    setBusy(true);
    setError(null);
    setOracle(null);
    try {
      const res = await fetch("/api/solve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ problem: parsedObj, strategy, budget: { max_wall_seconds: budgetSec } }),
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
    if (!parsedObj || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/oracle", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ problem: parsedObj }),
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
<style>body{font-family:system-ui,sans-serif;max-width:780px;margin:40px auto;padding:0 24px;color:#0f2233;line-height:1.6}
h1{font-family:KaiTi,serif;margin:0 0 6px}table{width:100%;border-collapse:collapse;margin:18px 0}
th,td{border:1px solid #d4dfe8;padding:8px 10px;text-align:left;font-size:13px}th{background:#ebf0f5}
.meta{color:#4b657a;font-size:12px}</style></head><body>
<h1>Optimind · Decision Brief</h1>
<div class="meta">Problem: ${report.problem_type} · Digest: ${report.problem_digest} · Best: ${report.best?.objective ?? "—"} (${report.best?.solver ?? "none"})</div>
<table><tr><th>Solver</th><th>Status</th><th>Objective</th><th>Bound</th><th>Time</th><th>Verified</th></tr>
${(report.entries || []).map((e) => `<tr><td>${e.solver}</td><td>${e.status}</td><td>${e.objective ?? "—"}</td><td>${e.bound ?? "—"}</td><td>${e.solve_seconds}s</td><td>${e.valid ? "PASS" : "FAIL"}</td></tr>`).join("")}
</table><p class="meta">Generated by Optimind independent verification engine.</p></body></html>`;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `optimind-brief-${report.problem_digest || "run"}.html`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const bestEntry = report?.entries?.find((e) => report.best && e.solver === report.best.solver && e.valid) || null;

  return (
    <div className="om-stack">
      <div className="om-page-head">
        <div>
          <h1>{isZh ? "优化求解工作台" : "Optimization Studio"}</h1>
          <p>
            {isZh
              ? "输入实例或一键加载经典场景，执行精确求解、独立复算验证与穷举 Oracle 对账。"
              : "Load a preset or edit structured JSON to run exact solvers, independent verification, and brute-force oracle cross-checks."}
          </p>
        </div>
        {report && (
          <button type="button" className="om-btn" onClick={exportBrief}>
            {isZh ? "导出决策简报" : "Export Brief"}
          </button>
        )}
      </div>

      <div className="om-grid-4">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            className={`om-preset-btn ${activeKey === p.key ? "active" : ""}`.trim()}
            onClick={() => loadPreset(p)}
          >
            <strong>{isZh ? p.zh : p.en}</strong>
            <span className="om-mono" style={{ color: "var(--muted)", fontSize: 11 }}>{p.type}</span>
          </button>
        ))}
      </div>

      <div className="om-grid-2">
        <div className="om-card om-stack" style={{ gap: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <strong>{isZh ? "问题实例（JSON）" : "Problem Instance (JSON)"}</strong>
            <Pill text={parsedObj ? ptype : "INVALID JSON"} tone={parsedObj ? "ok" : "danger"} />
          </div>
          <textarea
            className="om-textarea"
            style={{ minHeight: 240 }}
            value={payloadText}
            onChange={(e) => setPayloadText(e.target.value)}
            spellCheck={false}
          />
          <div className="om-grid-even" style={{ gap: 12 }}>
            <label className="om-field">
              <span>{isZh ? "调度策略" : "Strategy"}</span>
              <select value={strategy} onChange={(e) => setStrategy(e.target.value as Strategy)}>
                <option value="adaptive">{isZh ? "自适应策略" : "Adaptive"}</option>
                <option value="fixed-portfolio">{isZh ? "固定算法组合" : "Fixed Portfolio"}</option>
                <option value="fixed-single">{isZh ? "单一精确求解" : "Exact Single"}</option>
              </select>
            </label>
            <label className="om-field">
              <span>{isZh ? `预算上限：${budgetSec}s` : `Budget: ${budgetSec}s`}</span>
              <input type="range" min={1} max={15} step={1} value={budgetSec} onChange={(e) => setBudgetSec(Number(e.target.value))} />
            </label>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="om-btn om-btn-primary" disabled={!parsedObj || busy} onClick={runSolve}>
              {busy ? (isZh ? "求解中…" : "Solving…") : isZh ? "执行求解与验证" : "Solve & Verify"}
            </button>
            <button type="button" className="om-btn" disabled={!parsedObj || busy} onClick={runOracleCheck}>
              {isZh ? "穷举 Oracle 对账" : "Oracle Cross-Check"}
            </button>
          </div>
          {error && <div className="om-callout danger">{error}</div>}
        </div>

        <div className="om-stack" style={{ gap: 16 }}>
          {!report && !oracle && (
            <div className="om-card om-callout">
              {isZh
                ? "点击左侧“执行求解与验证”即可看到实时背包容量装载图、指派成本矩阵或车间调度甘特图，并逐项展示独立验证状态。"
                : "Run Solve & Verify to render live capacity packing bars, assignment heatmaps, or Job-Shop Gantt schedules alongside independent verification status."}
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

              {bestEntry?.solution && (
                <SolutionVisual
                  problemType={report.problem_type || ptype}
                  problem={parsedObj}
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
