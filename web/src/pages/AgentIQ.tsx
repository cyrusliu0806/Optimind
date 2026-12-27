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

interface TraceStep {
  step: string;
  solver?: string;
  reason?: string;
  budget_share?: number;
  slice_seconds?: number;
  status?: string;
  objective?: number | null;
  termination_reason?: string;
  valid?: boolean;
  improved?: boolean;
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
    try {
      return JSON.parse(payloadText);
    } catch {
      return null;
    }
  }, [payloadText]);

  const stopLabel = (code?: string) => {
    if (!code) return "—";
    if (isZh) {
      return (
        {
          proven: "已获最优证明，提前终止",
          budget_exhausted: "共享预算耗尽",
          agent_step_budget: "达到调度步数上限",
          plan_completed: "自适应计划执行完毕",
          optimal_proved: "已获最优证明，提前终止",
        } as Record<string, string>
      )[code] ?? code;
    }
    return (
      {
        proven: "Optimality proved — stopped early",
        optimal_proved: "Optimality proved — stopped early",
        budget_exhausted: "Shared budget exhausted",
        agent_step_budget: "Step limit reached",
        plan_completed: "Adaptive plan completed",
      } as Record<string, string>
    )[code] ?? code;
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
        body: JSON.stringify({
          problem: parsed,
          budget: { max_wall_seconds: budgetSec },
          strategy: "adaptive",
        }),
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

  return (
    <div className="om-stack">
      <div className="om-page-head">
        <div>
          <h1>{isZh ? "自适应策略透视" : "Portfolio Strategy Explorer"}</h1>
          <p>
            {isZh
              ? "确定性特征驱动路由（非大模型猜测）：完整揭示每一步为何选择该算法、分到多少预算、耗时与终止依据。"
              : "Deterministic, feature-driven routing (not LLM guesswork). Inspect why each solver was picked, how budget slices were spent, and why execution stopped."}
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
        <div className="om-card om-stack" style={{ gap: 14 }}>
          <strong style={{ fontSize: 14 }}>{isZh ? "实例定义" : "Instance Definition"}</strong>
          <textarea
            className="om-textarea"
            value={payloadText}
            onChange={(e) => setPayloadText(e.target.value)}
            spellCheck={false}
          />
          {!parsed && <div className="om-callout danger">{isZh ? "JSON 格式有误" : "Invalid JSON syntax"}</div>}
          <label className="om-field">
            <span>{isZh ? `共享总预算：${budgetSec}s` : `Shared budget: ${budgetSec}s`}</span>
            <input type="range" min={1} max={30} value={budgetSec} onChange={(e) => setBudgetSec(Number(e.target.value))} />
          </label>
          <button type="button" className="om-btn om-btn-primary" disabled={!parsed || busy} onClick={run}>
            {busy ? (isZh ? "策略执行中…" : "Running policy…") : isZh ? "运行自适应组合 ▶" : "Run Adaptive Policy ▶"}
          </button>
          {error && <div className="om-callout danger">{error}</div>}
          <div className="om-callout">
            {isZh
              ? "每一条路由决策均可由实例特征与执行轨迹完全复现；存在多项式精确解时优先调用 Exact DP 或匈牙利算法。"
              : "Every routing choice is fully reproducible from extracted instance features and the trace. Polynomial exact solvers run first when applicable."}
          </div>
        </div>

        <div className="om-stack" style={{ gap: 16 }}>
          {!data?.ok && (
            <div className="om-card om-callout">
              {isZh
                ? "点击“运行自适应组合”查看实例特征、预算耗时瀑布图与逐步求解决策表。"
                : "Run the adaptive policy to inspect extracted instance features, the execution waterfall, and the step-by-step trace table."}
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
                  <strong style={{ fontSize: 13.5 }}>{isZh ? "实例特征（路由依据）" : "Extracted Instance Features"}</strong>
                  <div className="om-visual-legend" style={{ marginTop: 0 }}>
                    {Object.entries(data.features).map(([k, v]) => (
                      <span key={k} className="om-item-chip om-mono">
                        <b>{k}</b>={String(v)}
                      </span>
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
                        <td>
                          {s.status ? (
                            <Pill
                              text={s.status}
                              tone={s.status === "OPTIMAL" ? "ok" : s.status === "FEASIBLE" ? "muted" : "warn"}
                            />
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="om-mono">{s.objective ?? "—"}</td>
                        <td className="om-mono">
                          {s.slice_seconds != null ? `${(s.slice_seconds * 1000).toFixed(2)} ms` : "—"}
                        </td>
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
    </div>
  );
}
