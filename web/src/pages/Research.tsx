import { useLang } from '../lib/i18n'

// Research & Evidence page: math models, mechanisms, frozen experiment results and
// honest limitations. All numbers below are recorded runs from experiments/v2
// (JSONL kept append-only) — nothing on this page is invented.
// 研究与证据页：数学模型、机制、冻结实验结果与如实局限。
// 以下数字全部来自 experiments/v2 的真实记录（JSONL 只增不删），无任何虚构。

const DEV_RUN = {
  file: 'experiments/v2/results/strategies_dev_20261226_175337.jsonl',
  budget: 3.0,
  rows: [
    { inst: 'Knapsack n=30 (synthetic)', obj: { A: '961', B: '961', C: '961' }, t: { A: '0.002s', B: '0.001s', C: '0.000s' } },
    { inst: 'Knapsack n=2000 correlated (synthetic)', obj: { A: '25049', B: '25049', C: '25049' }, t: { A: '0.602s', B: '0.546s', C: '0.324s' } },
    { inst: 'Assignment n=8 blocked (synthetic)', obj: { A: '96', B: '96', C: '96' }, t: { A: '0.004s', B: '0.004s', C: '0.023s' } },
    { inst: 'Assignment n=12 (synthetic)', obj: { A: '87', B: '87', C: '87' }, t: { A: '0.009s', B: '0.009s', C: '0.000s' } },
    { inst: 'Job-Shop 5×8×3 (synthetic)', obj: { A: '275', B: '275', C: '275' }, t: { A: '0.003s', B: '0.004s', C: '0.003s' } },
    { inst: 'Job-Shop square 18×18, 324 ops (synthetic)', obj: { A: '1330', B: '1330', C: '1330' }, t: { A: '0.875s', B: '1.712s', C: '0.848s' } },
  ],
}

export function ResearchPage() {
  const { t } = useLang()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 980 }}>
      <header>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '1.35rem', margin: '4px 0 4px' }}>
          Research & Evidence <span style={{ color: 'var(--text-2)', fontSize: '0.95rem', fontWeight: 400 }}>研究与证据</span>
        </h1>
        <p style={{ color: 'var(--text-2)', fontSize: '0.82rem' }}>{t('research.subtitle')}</p>
      </header>

      <section className="om-card">
        <h2 style={{ fontSize: '0.92rem', margin: 0 }}>{t('research.models')}</h2>
        <ul style={{ margin: '10px 0 0', paddingLeft: 20, fontSize: '0.8rem', lineHeight: 1.8, color: 'var(--text-2)' }}>
          <li>
            <strong>0-1 Knapsack</strong> — max Σv·x s.t. Σw·x ≤ C, x∈{'{0,1}'}; solvers: CP-SAT, exact DP O(n·C) (cell-capped), greedy ratio, hill-climbing.
          </li>
          <li>
            <strong>Assignment</strong> — min Σc(a,t)·x s.t. each task exactly one allowed agent, per-agent capacity; solvers: CP-SAT, Hungarian O(n³) (dummy tasks, big-M blocked cells ⇒ infeasibility proof).
          </li>
          <li>
            <strong>Job-Shop</strong> — minimize makespan C<sub>max</sub> with per-job precedence chains and machine no-overlap (disjunctive graph); solvers: CP-SAT interval model, SPT/LPT non-delay dispatching, adjacent-swap local search on machine sequences.
          </li>
        </ul>
      </section>

      <section className="om-card">
        <h2 style={{ fontSize: '0.92rem', margin: 0 }}>{t('research.adaptive')}</h2>
        <p style={{ margin: '10px 0 0', fontSize: '0.8rem', lineHeight: 1.8, color: 'var(--text-2)' }}>
          Deterministic feature-driven policy: extract instance features (sizes, capacity ratio, DP cell count, allowed ratio, machine loads) → select an algorithm plan with declared budget shares → execute with real per-step budget slicing (a step can never consume the whole budget) → keep the best verified incumbent → stop on proof / budget / no-improvement. It is NOT an LLM system; every decision is reproducible from the trace.
          <br />
          <span style={{ fontSize: '0.74rem' }}>
            （中文）确定性特征驱动策略：提取实例特征 → 以声明的预算份额生成算法计划 → 逐步真实切片执行 → 保留最佳已验证解 → 在证明/预算/无改善时停止。非 LLM 系统，每个决策可由轨迹复现。
          </span>
        </p>
      </section>

      <section className="om-card">
        <h2 style={{ fontSize: '0.92rem', margin: 0 }}>{t('research.budget')}</h2>
        <ul style={{ margin: '10px 0 0', paddingLeft: 20, fontSize: '0.8rem', lineHeight: 1.8, color: 'var(--text-2)' }}>
          <li>Wall budget: monotonic clock, shared deadline across all steps and algorithms.</li>
          <li>Deterministic budget: CP-SAT <code>max_deterministic_time</code>, consumed (not re-granted) through the shared ledger; response deterministic_time recorded for audit.</li>
          <li>Termination reasons are explicit: solver_proved / wall_budget / det_budget / algorithm_completed / agent_stopped.</li>
          <li>Status honesty: TIMEOUT only when the budget is exhausted without an incumbent; FEASIBLE keeps a verified incumbent; PROVEN_INFEASIBLE only from a proof.</li>
        </ul>
      </section>

      <section className="om-card">
        <h2 style={{ fontSize: '0.92rem', margin: 0 }}>
          {t('research.experiments')} <span style={{ color: 'var(--text-2)', fontWeight: 400, fontSize: '0.72rem' }}>(dev split, budget {DEV_RUN.budget}s)</span>
        </h2>
        <table style={{ width: '100%', fontSize: '0.76rem', marginTop: 10, borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ color: 'var(--text-2)', textAlign: 'left' }}>
              <th style={th}>Instance</th>
              <th style={th}>A: obj / time</th>
              <th style={th}>B: obj / time</th>
              <th style={th}>C: obj / time</th>
            </tr>
          </thead>
          <tbody>
            {DEV_RUN.rows.map((r) => (
              <tr key={r.inst} style={{ borderTop: '1px solid var(--border)' }}>
                <td style={td}>{r.inst}</td>
                <td style={td}>{r.obj.A} / {r.t.A}</td>
                <td style={td}>{r.obj.B} / {r.t.B}</td>
                <td style={td}>{r.obj.C} / {r.t.C}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ color: 'var(--text-2)', fontSize: '0.7rem', marginTop: 8, fontFamily: 'Space Grotesk, monospace' }}>
          raw records: {DEV_RUN.file}
        </div>
        <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, marginTop: 10, fontSize: '0.76rem', color: 'var(--text-2)', lineHeight: 1.7 }}>
          <strong style={{ color: 'var(--text-1)' }}>Independent confirmation split (frozen SHA 812c3be1…, 36 instances × 3 strategies, seeds disjoint from dev — no retuning):</strong>
          <table style={{ width: '100%', fontSize: '0.74rem', marginTop: 8, borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ color: 'var(--text-2)', textAlign: 'left' }}>
                <th style={th}>C vs X (objective)</th><th style={th}>S</th><th style={th}>M</th><th style={th}>H</th>
              </tr>
            </thead>
            <tbody>
              <tr style={{ borderTop: '1px solid var(--border)' }}><td style={td}>vs A / assignment</td><td style={td}>4 tie</td><td style={td}>4 tie</td><td style={{ ...td, color: '#4ade80' }}>4 WIN</td></tr>
              <tr style={{ borderTop: '1px solid var(--border)' }}><td style={td}>vs A / jobshop</td><td style={td}>4 tie</td><td style={td}>4 tie</td><td style={{ ...td, color: '#f87171' }}>4 LOSS</td></tr>
              <tr style={{ borderTop: '1px solid var(--border)' }}><td style={td}>vs A / knapsack</td><td style={td}>4 tie</td><td style={td}>4 tie</td><td style={td}>4 tie</td></tr>
              <tr style={{ borderTop: '1px solid var(--border)' }}><td style={td}>vs B / all types</td><td style={td} colSpan={3}>ties everywhere except jobshop/H (4 loss)</td></tr>
            </tbody>
          </table>
          <div style={{ marginTop: 8 }}>
            <strong>What the frozen confirm set shows (honest):</strong> Adaptive <strong>WINS decisively</strong> when a fast exact algorithm exists for the family — on hard assignments (n=60, 15% blocked) it reaches objective 123 in 0.003s via Hungarian while fixed CP-SAT reaches only 439 in the full 3s. Adaptive <strong>LOSES</strong> on hard Job-Shop (18×18 square): the budget slicing dilutes the CP-SAT search (1395 vs 1390). Everything else ties. Applicability condition, not general superiority.
            <br />
            <span style={{ fontSize: '0.72rem' }}>（中文）确认集诚实结论：存在快速精确算法（指派+Hungarian）时 Adaptive 决定性获胜（0.003s 拿到 123 vs CP-SAT 3s 只到 439）；高难 Job-Shop 上预算切片稀释搜索导致全败（1395 vs 1390）；其余全平。这是适用条件结论，不是普遍优势。修复方向（份额按特征跳过低收益步骤）记录为后续工作，不在确认集上调参。</span>
          </div>
        </div>
        <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, marginTop: 10, fontSize: '0.76rem', color: 'var(--text-2)', lineHeight: 1.7 }}>
          <strong style={{ color: 'var(--text-1)' }}>{t('research.negatives')}：</strong>
          Dev split: identical objectives on all 6 instances — NO quality advantage there; measured advantage was time-to-optimum only. Confirm split (above): 1 decisive win family, 1 loss family, everything else ties. Sample sizes are small (4 seeds per tier); no statistical significance claimed. Negative results are retained, not filtered.
          <br />
          <span style={{ fontSize: '0.72rem' }}>（中文）dev 集无质量优势（仅速度）；确认集一胜族一败族余全平；每层仅 4 种子，不宣称统计显著性；负面结果全保留不过滤。</span>
        </div>
      </section>

      <section className="om-card">
        <h2 style={{ fontSize: '0.92rem', margin: 0 }}>{t('research.repro')}</h2>
        <pre style={{ fontSize: '0.72rem', background: 'rgba(2,6,23,0.55)', borderRadius: 8, padding: 12, overflowX: 'auto', color: 'var(--text-2)' }}>
{`# strategy comparison (frozen dev matrix)
PYTHONPATH=src python experiments/v2/run_strategies.py

# full test suite
PYTHONPATH=src python -m pytest tests/ -q

# standalone service + web
PYTHONPATH=src python -m uvicorn optimind.v2.webapi:app --port 8031
cd web && npm run dev`}
        </pre>
      </section>
    </div>
  )
}

const th = { padding: '6px 8px', fontWeight: 500 } as const
const td = { padding: '6px 8px' } as const
