import { CONFIRM_SUMMARY } from "../data/confirmSummary";
import type { Lang } from "../lib/i18n";

export function MiniSpeedupCard({ lang }: { lang: Lang }) {
  const isZh = lang === "zh";
  // Real hard-assignment confirmation values (4-seed means, 3.0s budget):
  // A (fixed CP-SAT): 2.816s / cost 465  |  B (portfolio): 3.007s / cost 114  |  C (adaptive): 0.003s / cost 114
  const bars = [
    { label: isZh ? "单一 CP-SAT" : "CP-SAT only", obj: 465, time: "2.82s", pct: 94, color: "var(--muted-dim)" },
    { label: isZh ? "固定组合" : "Portfolio", obj: 114, time: "3.01s", pct: 100, color: "var(--amber)" },
    { label: isZh ? "自适应策略" : "Adaptive", obj: 114, time: "0.003s", pct: 3, color: "var(--ok)" },
  ];
  return (
    <div className="om-pulse-card">
      <div className="om-pulse-head">
        <div>
          <span className="om-pulse-kicker">{isZh ? "冻结确认集实测 · 高难指派" : "Frozen Confirm · Hard Assignment"}</span>
          <strong className="om-pulse-big">938×</strong>
          <span className="om-pulse-sub">
            {isZh ? "成本 114（基线 465）· 0.003s 获证" : "Cost 114 vs 465 · proven in 0.003s"}
          </span>
        </div>
        <span className="om-verified-tag">{isZh ? "0 违约" : "0 violations"}</span>
      </div>
      <div className="om-mini-bars">
        {bars.map((b) => (
          <div key={b.label} className="om-mini-bar-row">
            <span>{b.label}</span>
            <div className="om-mini-track">
              <div className="om-mini-fill" style={{ width: `${Math.max(4, b.pct)}%`, background: b.color }} />
            </div>
            <b className="om-mono">{b.time}</b>
          </div>
        ))}
      </div>
      <p className="om-pulse-foot">
        {isZh
          ? "仅代表存在快速精确算法的指派族；高难车间调度负面结果见研究页。"
          : "Applies when an exact polynomial solver exists; hard Job-Shop loss disclosed in Evidence."}
      </p>
    </div>
  );
}

export function ArenaBarChart({
  entries,
  sense,
  lang,
}: {
  entries: Array<{ solver: string; objective: number | null; solve_seconds: number; status: string; valid: boolean }>;
  sense: "max" | "min";
  lang: Lang;
}) {
  const isZh = lang === "zh";
  const nums = entries.filter((e) => typeof e.objective === "number").map((e) => Number(e.objective));
  if (!nums.length) return null;
  const maxVal = Math.max(1, ...nums);
  return (
    <div className="om-visual">
      <div className="om-visual-head">
        <strong>{isZh ? "目标值与状态对照" : "Objective & Proof Comparison"}</strong>
        <span className="om-mono">{sense === "max" ? (isZh ? "越大越优" : "higher is better") : (isZh ? "越小越优" : "lower is better")}</span>
      </div>
      <div className="om-hbar-list">
        {entries.map((e) => {
          const val = typeof e.objective === "number" ? e.objective : 0;
          const pct = Math.max(4, (val / maxVal) * 100);
          const color = !e.valid
            ? "var(--danger)"
            : e.status === "OPTIMAL"
              ? "var(--ok)"
              : "var(--brand)";
          return (
            <div className="om-hbar-row" key={e.solver}>
              <span className="om-mono om-hbar-name">{e.solver}</span>
              <div className="om-hbar-track">
                <div className="om-hbar-fill" style={{ width: `${pct}%`, background: color }} />
              </div>
              <span className="om-mono om-hbar-val">
                {e.objective ?? "—"} · {(e.solve_seconds * 1000).toFixed(2)} ms
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ConfirmStudyChart({ lang }: { lang: Lang }) {
  const isZh = lang === "zh";
  // Log-scaled mean wall time across the 9 (type × tier) cells (36 frozen instances, 108 runs)
  const minLog = Math.log10(0.001);
  const maxLog = Math.log10(4.0);
  const pct = (sec: number) => {
    const clamped = Math.max(0.001, Math.min(4.0, sec));
    return Math.max(3, ((Math.log10(clamped) - minLog) / (maxLog - minLog)) * 100);
  };
  const fmtSec = (sec: number) => (sec < 0.001 ? "<1ms" : `${sec.toFixed(3)}s`);
  const axisTicks = [
    { label: "1ms", pos: 0 },
    { label: "10ms", pos: ((Math.log10(0.01) - minLog) / (maxLog - minLog)) * 100 },
    { label: "100ms", pos: ((Math.log10(0.1) - minLog) / (maxLog - minLog)) * 100 },
    { label: "1s", pos: ((Math.log10(1.0) - minLog) / (maxLog - minLog)) * 100 },
    { label: "3s", pos: ((Math.log10(3.0) - minLog) / (maxLog - minLog)) * 100 },
  ];
  return (
    <div className="om-visual">
      <div className="om-visual-head">
        <strong>{isZh ? "36 例冻结确认集：平均求解耗时（对数轴）" : "Frozen 36-Instance Confirm Set: Mean Runtime (log scale)"}</strong>
        <span className="om-mono">{isZh ? "越短越快 · 预算 3.0s" : "shorter is faster · 3.0s budget"}</span>
      </div>
      <div className="om-confirm-axis" aria-hidden="true">
        <span />
        <div className="om-axis-ticks">
          {axisTicks.map((t) => (
            <span key={t.label} style={{ left: `${t.pos}%` }}>{t.label}</span>
          ))}
        </div>
        <span />
      </div>
      <div className="om-confirm-grid">
        {CONFIRM_SUMMARY.map((r) => {
          const outcome =
            r.win > 0 ? { cls: "win", txt: isZh ? `${r.win}/4 胜` : `${r.win}/4 WIN` }
            : r.loss > 0 ? { cls: "loss", txt: isZh ? `${r.loss}/4 负` : `${r.loss}/4 LOSS` }
            : { cls: "tie", txt: isZh ? "4/4 平" : "4/4 TIE" };
          return (
            <div className="om-confirm-row" key={`${r.type}-${r.tier}`}>
              <div className="om-confirm-label">
                <span>
                  <span className="om-mono">{r.type} · {r.tier}</span>
                  {r.loss > 0 && (
                    <span className="om-loss-note">
                      {isZh
                        ? `（目标 ${r.meanObjC} vs ${r.meanObjA} · 0/4 获证）`
                        : `(obj ${r.meanObjC} vs ${r.meanObjA} · 0/4 proven)`}
                    </span>
                  )}
                </span>
                <span className={`om-outcome ${outcome.cls}`}>{outcome.txt}</span>
              </div>
              <div className="om-confirm-bars">
                <div className="om-c-line">
                  <small>A</small>
                  <div className="om-c-track"><i style={{ width: `${pct(r.meanWallA)}%`, background: "var(--muted-dim)" }} /></div>
                  <em className="om-mono">{fmtSec(r.meanWallA)}</em>
                </div>
                <div className="om-c-line">
                  <small>B</small>
                  <div className="om-c-track"><i style={{ width: `${pct(r.meanWallB)}%`, background: "var(--amber)" }} /></div>
                  <em className="om-mono">{fmtSec(r.meanWallB)}</em>
                </div>
                <div className="om-c-line">
                  <small>C</small>
                  <div className="om-c-track"><i style={{ width: `${pct(r.meanWallC)}%`, background: r.loss > 0 ? "var(--danger)" : "var(--ok)" }} /></div>
                  <em className="om-mono">{fmtSec(r.meanWallC)}</em>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="om-visual-legend">
        <span className="om-item-chip"><i className="om-swatch" style={{ background: "var(--muted-dim)" }} /> A: {isZh ? "单一 CP-SAT" : "Fixed Single"}</span>
        <span className="om-item-chip"><i className="om-swatch" style={{ background: "var(--amber)" }} /> B: {isZh ? "固定组合" : "Fixed Portfolio"}</span>
        <span className="om-item-chip"><i className="om-swatch" style={{ background: "var(--ok)" }} /> C: {isZh ? "自适应策略" : "Adaptive"}</span>
      </div>
    </div>
  );
}

export function BudgetWaterfall({
  trace,
  lang,
}: {
  trace: Array<{ step: string; solver?: string; slice_seconds?: number; status?: string; objective?: number | null; valid?: boolean }>;
  lang: Lang;
}) {
  const isZh = lang === "zh";
  const steps = trace.filter((s) => s.solver);
  if (!steps.length) return null;
  const maxS = Math.max(0.001, ...steps.map((s) => Number(s.slice_seconds || 0.001)));
  return (
    <div className="om-visual">
      <div className="om-visual-head">
        <strong>{isZh ? "求解步骤与耗时分布" : "Step Execution & Time Waterfall"}</strong>
        <span className="om-mono">{steps.length} {isZh ? "步" : steps.length === 1 ? "step" : "steps"}</span>
      </div>
      <div className="om-hbar-list">
        {steps.map((s, i) => {
          const t = Number(s.slice_seconds || 0);
          const w = Math.max(5, (t / maxS) * 100);
          const color = s.status === "OPTIMAL" ? "var(--ok)" : s.valid === false ? "var(--danger)" : "var(--brand)";
          return (
            <div className="om-hbar-row" key={`${s.solver}-${i}`}>
              <span className="om-mono om-hbar-name">{i + 1}. {s.solver}</span>
              <div className="om-hbar-track">
                <div className="om-hbar-fill" style={{ width: `${w}%`, background: color }} />
              </div>
              <span className="om-mono om-hbar-val">
                {s.status} · {(t * 1000).toFixed(2)} ms
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
