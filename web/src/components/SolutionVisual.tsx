import type { Lang } from "../lib/i18n";

const JOB_COLORS = [
  "var(--brand)",
  "var(--danger)",
  "var(--ok)",
  "#7c3aed",
  "#b45309",
  "#0f766e",
];

export function SolutionVisual({
  problemType,
  problem,
  solution,
  lang,
}: {
  problemType: string;
  problem: Record<string, any> | null;
  solution: Record<string, any> | null;
  lang: Lang;
}) {
  if (!problem || !solution) return null;
  const isZh = lang === "zh";

  if (problemType === "knapsack" && Array.isArray(solution.selected) && Array.isArray(problem.items)) {
    const cap = Math.max(1, Number(problem.capacity || 1));
    const selSet = new Set(solution.selected.map(String));
    const items = problem.items as Array<{ id: string; weight: number; value: number }>;
    const chosen = items.filter((it) => selSet.has(String(it.id)));
    const usedW = chosen.reduce((s, it) => s + Number(it.weight), 0);
    const totalV = chosen.reduce((s, it) => s + Number(it.value), 0);
    const pct = Math.min(100, (usedW / cap) * 100);
    const over = usedW > cap + 1e-9;

    return (
      <div className="om-visual">
        <div className="om-visual-head">
          <strong>{isZh ? "背包容量装载视图" : "Capacity Packing View"}</strong>
          <span className="om-mono">
            {isZh
              ? `重量 ${usedW} / ${cap}（${pct.toFixed(0)}%）· 总价值 ${totalV}`
              : `Weight ${usedW} / ${cap} (${pct.toFixed(0)}%) · Value ${totalV}`}
          </span>
        </div>
        <div className="om-pack-bar" role="img" aria-label={`Capacity used ${usedW} of ${cap}`}>
          {chosen.map((it, idx) => {
            const wPct = Math.max(3, (Number(it.weight) / cap) * 100);
            return (
              <div
                key={it.id}
                className="om-pack-seg"
                style={{ width: `${wPct}%`, background: over ? "var(--danger)" : JOB_COLORS[idx % JOB_COLORS.length] }}
                title={`${it.id}: w=${it.weight}, v=${it.value}`}
              >
                {wPct > 11 ? it.id : ""}
              </div>
            );
          })}
        </div>
        <div className="om-visual-legend">
          {items.map((it) => {
            const cIdx = chosen.findIndex((c) => c.id === it.id);
            const on = cIdx >= 0;
            const cColor = on ? (over ? "var(--danger)" : JOB_COLORS[cIdx % JOB_COLORS.length]) : undefined;
            return (
              <span
                key={it.id}
                className={`om-item-chip ${on ? "on" : ""}`}
                style={on ? { borderColor: cColor, color: "var(--ink)", background: `color-mix(in srgb, ${cColor} 12%, var(--surface))` } : undefined}
              >
                {on && <i className="om-swatch" style={{ background: cColor }} />}
                <b>{it.id}</b> w{it.weight} · v{it.value}
              </span>
            );
          })}
        </div>
      </div>
    );
  }

  if (
    problemType === "assignment" &&
    solution.assignments &&
    Array.isArray(problem.agent_ids) &&
    Array.isArray(problem.task_ids) &&
    Array.isArray(problem.costs)
  ) {
    const agents = problem.agent_ids as string[];
    const tasks = problem.task_ids as string[];
    const costs = problem.costs as number[][];
    const allowed = problem.allowed as boolean[][] | undefined;
    const flatCosts = costs.flat().filter((n) => Number.isFinite(n));
    const minC = Math.min(...flatCosts);
    const maxC = Math.max(...flatCosts, minC + 1);
    const chosenPairs = new Set(
      Object.entries(solution.assignments as Record<string, string>).map(([t, a]) => `${a}::${t}`),
    );

    return (
      <div className="om-visual">
        <div className="om-visual-head">
          <strong>{isZh ? "指派成本矩阵" : "Assignment Cost Matrix"}</strong>
          <span className="om-mono">
            {isZh ? `总成本 ${solution.objective ?? "—"}` : `Total cost ${solution.objective ?? "—"}`}
          </span>
        </div>
        <div className="om-matrix-wrap">
          <table className="om-matrix">
            <thead>
              <tr>
                <th />
                {tasks.map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {agents.map((a, ai) => (
                <tr key={a}>
                  <th>{a}</th>
                  {tasks.map((t, ti) => {
                    const isBlocked = allowed && allowed[ai] && allowed[ai][ti] === false;
                    const isChosen = chosenPairs.has(`${a}::${t}`);
                    const cost = costs[ai][ti];
                    const norm = (cost - minC) / Math.max(1e-9, maxC - minC);
                    return (
                      <td
                        key={t}
                        className={`${isBlocked ? "blocked" : ""} ${isChosen ? "chosen" : ""}`}
                        style={
                          !isBlocked && !isChosen
                            ? { background: `color-mix(in srgb, var(--brand) ${Math.round(4 + norm * 16)}%, transparent)` }
                            : undefined
                        }
                        title={
                          isBlocked
                            ? `${a} → ${t}: disallowed`
                            : `${a} → ${t}: cost ${cost}${isChosen ? " (selected)" : ""}`
                        }
                      >
                        {isBlocked ? "×" : cost}
                        {isChosen && <span className="om-chosen-dot" aria-hidden="true">✓</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="om-visual-legend">
          <span
            className="om-item-chip"
            style={{ borderColor: "var(--ok)", background: "var(--ok-dim)", color: "var(--ok-text)", fontWeight: 600 }}
          >
            ✓ {isZh ? "已选最优匹配" : "Selected match"}
          </span>
          <span className="om-item-chip">× {isZh ? "禁配约束" : "Blocked pair"}</span>
        </div>
      </div>
    );
  }

  if (problemType === "jobshop" && Array.isArray(solution.schedule) && Array.isArray(problem.machines)) {
    const machines = problem.machines as string[];
    const sched = solution.schedule as Array<{ op_id?: string; id?: string; job?: string; machine: string; start: number; end: number }>;
    const jobs = Array.from(new Set(sched.map((s) => String(s.job || "j")))).sort();
    const makespan = Math.max(1, ...sched.map((s) => Number(s.end || 0)));
    const W = 720;
    const laneH = 44;
    const labelW = 68;
    const padR = 26;
    const padT = 26;
    const plotW = W - labelW - padR;
    const H = padT + machines.length * laneH + 28;
    const x = (t: number) => labelW + (t / makespan) * plotW;
    // Uniform integer step ticks so axis spacing is always even (e.g. 0,3,6,9,12,15)
    const stepCandidates = [1, 2, 3, 4, 5, 10, 15, 20, 25, 50, 100];
    const step = stepCandidates.find((s) => makespan / s <= 6) ?? Math.ceil(makespan / 5);
    const ticks: number[] = [];
    for (let t = 0; t < makespan; t += step) ticks.push(t);
    if (ticks[ticks.length - 1] !== makespan) ticks.push(makespan);

    return (
      <div className="om-visual">
        <div className="om-visual-head">
          <strong>{isZh ? "车间调度甘特图" : "Job-Shop Gantt Schedule"}</strong>
          <span className="om-mono">
            {isZh ? `总工期 Cmax = ${makespan}` : `Makespan Cmax = ${makespan}`}
          </span>
        </div>
        <div className="om-svg-scroll">
          <svg viewBox={`0 0 ${W} ${H}`} className="om-gantt-svg" role="img" aria-label={`Job-Shop Gantt makespan ${makespan}`}>
            {ticks.map((tk, i) => (
              <g key={`${tk}-${i}`}>
                <line x1={x(tk)} y1={padT} x2={x(tk)} y2={H - 22} stroke="var(--line)" strokeDasharray="3 3" />
                <text x={x(tk)} y={H - 6} textAnchor="middle" fill="var(--muted)" fontSize="11" fontFamily="var(--font-mono)">
                  {tk}
                </text>
              </g>
            ))}
            {machines.map((m, mi) => {
              const y = padT + mi * laneH;
              return (
                <g key={m}>
                  <rect x={labelW} y={y + 3} width={plotW} height={laneH - 6} rx="6" fill="var(--soft)" opacity="0.6" />
                  <text x={labelW - 10} y={y + laneH / 2 + 4} textAnchor="end" fill="var(--ink-soft)" fontSize="12" fontWeight="600" fontFamily="var(--font-mono)">
                    {m}
                  </text>
                </g>
              );
            })}
            {sched.map((op) => {
              const mi = machines.indexOf(op.machine);
              if (mi < 0) return null;
              const ji = Math.max(0, jobs.indexOf(String(op.job || "j")));
              const bx = x(op.start);
              const bw = Math.max(4, x(op.end) - bx);
              const by = padT + mi * laneH + 7;
              const bh = laneH - 14;
              const label = String(op.op_id || op.id || "");
              const labelFits = bw >= label.length * 7.2 + 12;
              return (
                <g key={`${op.machine}-${label}-${op.start}`}>
                  <title>{`${label} (${op.job}): [${op.start} → ${op.end}] on ${op.machine}`}</title>
                  <rect x={bx} y={by} width={bw} height={bh} rx="6" fill={JOB_COLORS[ji % JOB_COLORS.length]} opacity="0.92" />
                  {labelFits && (
                    <text x={bx + bw / 2} y={by + bh / 2 + 4} textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="600" fontFamily="var(--font-mono)">
                      {label}
                    </text>
                  )}
                </g>
              );
            })}
            <line x1={x(makespan)} y1={padT - 6} x2={x(makespan)} y2={H - 22} stroke="var(--amber)" strokeWidth="2" strokeDasharray="4 2" />
            <text x={x(makespan)} y={padT - 10} textAnchor="end" fill="var(--amber-text)" fontSize="10.5" fontWeight="700" fontFamily="var(--font-mono)">
              Cmax {makespan}
            </text>
          </svg>
        </div>
        <div className="om-visual-legend">
          {jobs.map((j, i) => (
            <span key={j} className="om-item-chip">
              <i className="om-swatch" style={{ background: JOB_COLORS[i % JOB_COLORS.length] }} />
              {j}
            </span>
          ))}
        </div>
      </div>
    );
  }

  return null;
}
