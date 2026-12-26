import { useMemo, useState } from 'react'

import { Pill } from '../components/ui'

// ---- V2 types mirroring optimind.v2.webapi ----

type SolveStatus = 'OPTIMAL' | 'FEASIBLE' | 'UNKNOWN' | 'TIMEOUT' | 'PROVEN_INFEASIBLE' | 'INVALID_SOLUTION'

interface ArenaEntry {
  solver: string
  status: SolveStatus
  objective: number | null
  bound: number | null
  solve_seconds: number
  valid: boolean
  violations: string[]
}

interface TraceStep {
  step: string
  solver?: string
  status?: string
  objective?: number | null
  valid?: boolean
  problem_type?: string
  llm_hint?: boolean
}

interface SolveReport {
  ok: boolean
  error?: string
  problem_type?: string
  problem_digest?: string
  entries?: ArenaEntry[]
  best?: { solver: string; objective: number } | null
  trace?: TraceStep[]
  total_seconds?: number
}

type ProblemType = 'knapsack' | 'assignment' | 'jobshop'

const TYPES: { key: ProblemType; en: string; zh: string; hint: string }[] = [
  { key: 'knapsack', en: 'Knapsack', zh: '背包选择', hint: 'maximize value under capacity' },
  { key: 'assignment', en: 'Assignment', zh: '任务指派', hint: 'minimize cost, one task per agent' },
  { key: 'jobshop', en: 'Job-Shop', zh: '车间调度', hint: 'minimize makespan with machine mutex' },
]

const EXAMPLES: Record<ProblemType, object> = {
  knapsack: {
    items: [
      { id: 'gpu-hour', weight: 12, value: 48 },
      { id: 'cryostat', weight: 7, value: 30 },
      { id: 'mass-spec', weight: 5, value: 22 },
      { id: 'cleanroom', weight: 9, value: 35 },
      { id: 'microscope', weight: 4, value: 16 },
      { id: 'wind-tunnel', weight: 15, value: 52 },
      { id: 'sequencer', weight: 3, value: 13 },
      { id: 'centrifuge', weight: 6, value: 24 },
    ],
    capacity: 25,
  },
  assignment: {
    agent_ids: ['team-alpha', 'team-beta', 'team-gamma', 'team-delta'],
    task_ids: ['t-clean', 't-annotate', 't-train', 't-eval'],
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
    machines: ['m1', 'm2'],
    jobs: [
      { id: 'j1', operations: [{ id: 'o1', machine: 'm1', duration: 3 }, { id: 'o2', machine: 'm2', duration: 2 }] },
      { id: 'j2', operations: [{ id: 'o3', machine: 'm2', duration: 4 }, { id: 'o4', machine: 'm1', duration: 1 }] },
    ],
  },
}

const STATUS_TONE: Record<SolveStatus, 'ok' | 'muted' | 'warn' | 'danger'> = {
  OPTIMAL: 'ok',
  FEASIBLE: 'muted',
  UNKNOWN: 'warn',
  TIMEOUT: 'warn',
  PROVEN_INFEASIBLE: 'danger',
  INVALID_SOLUTION: 'danger',
}

const STATUS_ZH: Record<SolveStatus, string> = {
  OPTIMAL: '已证明最优',
  FEASIBLE: '可行解',
  UNKNOWN: '未知',
  TIMEOUT: '预算耗尽',
  PROVEN_INFEASIBLE: '已证明不可行',
  INVALID_SOLUTION: '验证拒绝',
}

// schedule row shape returned by the jobshop solver
interface SchedRow {
  op: string
  job: string
  machine: string
  start: number
  end: number
}

export function StudioPage() {
  const [ptype, setPtype] = useState<ProblemType>('knapsack')
  const [payloadText, setPayloadText] = useState(() => JSON.stringify(EXAMPLES.knapsack, null, 2))
  const [budgetSec, setBudgetSec] = useState(10)
  const [report, setReport] = useState<SolveReport | null>(null)
  const [oracle, setOracle] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [requestPath, setRequestPath] = useState('')

  const parsed = useMemo<{ ok: boolean; msg: string }>(() => {
    try {
      const v = JSON.parse(payloadText)
      if (typeof v !== 'object' || v === null) return { ok: false, msg: 'Problem must be a JSON object' }
      return { ok: true, msg: 'JSON valid' }
    } catch (e) {
      return { ok: false, msg: (e as Error).message }
    }
  }, [payloadText])

  function pickType(t: ProblemType) {
    setPtype(t)
    setPayloadText(JSON.stringify(EXAMPLES[t], null, 2))
    setReport(null)
    setOracle(null)
    setError(null)
  }

  async function post<T>(path: string, body: object): Promise<T> {
    setRequestPath(path)
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`)
    return res.json() as Promise<T>
  }

  async function solve() {
    if (!parsed.ok || busy) return
    setBusy(true)
    setError(null)
    setOracle(null)
    try {
      const body = { problem: JSON.parse(payloadText), budget: { max_wall_seconds: budgetSec } }
      const data = await post<SolveReport>('/api/v2/solve', body)
      setReport(data)
      if (!data.ok) setError(data.error ?? 'solve failed')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function crossCheck() {
    if (!parsed.ok || busy) return
    setBusy(true)
    setError(null)
    try {
      const body = { problem: JSON.parse(payloadText) }
      const data = await post<{ ok: boolean; oracle?: Record<string, unknown>; error?: string }>('/api/v2/oracle', body)
      if (data.ok && data.oracle) setOracle(JSON.stringify(data.oracle, null, 1))
      else setError(data.error ?? 'oracle unavailable for this size')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const schedule = useMemo<SchedRow[]>(() => {
    if (ptype !== 'jobshop' || !report?.best) return []
    const entry = report.entries?.find((e) => e.solver === report.best?.solver)
    return (entry && extractSchedule(report)) || []
  }, [ptype, report])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <header>
        <div style={{ color: 'var(--text-2)', fontSize: '0.7rem', letterSpacing: '0.14em', textTransform: 'uppercase' }}>
          Optimind · Optimization Workspace
        </div>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '1.35rem', margin: '4px 0 2px' }}>
          Optimization Studio <span style={{ color: 'var(--text-2)', fontSize: '0.95rem', fontWeight: 400 }}>通用优化工作台</span>
        </h1>
        <div style={{ color: 'var(--text-2)', fontSize: '0.82rem' }}>
          Understand. Optimize. Verify. — 每个解都经独立验证器复算，状态学诚实分类（OPTIMAL 须有证明）。
        </div>
      </header>

      {/* ---- problem type selector ---- */}
      <div className="om-card" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {TYPES.map((t) => (
          <button
            key={t.key}
            className="om-btn"
            onClick={() => pickType(t.key)}
            style={{
              flex: '1 1 180px',
              textAlign: 'left',
              border: ptype === t.key ? '1px solid var(--accent, #2f6df6)' : '1px solid var(--border)',
              background: ptype === t.key ? 'rgba(47,109,246,0.08)' : undefined,
            }}
          >
            <div style={{ fontWeight: 600 }}>{t.en} <span style={{ color: 'var(--text-2)', fontWeight: 400 }}>{t.zh}</span></div>
            <div style={{ color: 'var(--text-2)', fontSize: '0.72rem' }}>{t.hint}</div>
          </button>
        ))}
      </div>

      {/* ---- input + budget ---- */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 280px', gap: 16 }}>
        <div className="om-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <strong style={{ fontSize: '0.88rem' }}>Problem Instance</strong>
            <Pill text={parsed.ok ? 'JSON ✓' : 'JSON ✗'} tone={parsed.ok ? 'ok' : 'danger'} />
          </div>
          <textarea
            value={payloadText}
            onChange={(e) => setPayloadText(e.target.value)}
            spellCheck={false}
            style={{
              width: '100%', minHeight: 220, resize: 'vertical', fontFamily: 'Space Grotesk, monospace',
              fontSize: '0.78rem', lineHeight: 1.5, borderRadius: 8, border: '1px solid var(--border)',
              background: 'rgba(2,6,23,0.55)', color: 'var(--text-1)', padding: 10,
            }}
          />
          {!parsed.ok && <div style={{ color: '#f87171', fontSize: '0.75rem', marginTop: 6 }}>{parsed.msg}</div>}
        </div>

        <div className="om-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <strong style={{ fontSize: '0.88rem' }}>Solve Budget</strong>
            <div style={{ color: 'var(--text-2)', fontSize: '0.72rem' }}>max_wall_seconds（所有算法共享）</div>
          </div>
          <input
            type="range" min={1} max={120} step={1} value={budgetSec}
            onChange={(e) => setBudgetSec(Number(e.target.value))}
            style={{ width: '100%' }}
          />
          <div style={{ fontFamily: 'Space Grotesk, monospace', fontSize: '0.85rem' }}>{budgetSec}s</div>
          <button className="om-btn" disabled={!parsed.ok || busy} onClick={solve} style={{ fontWeight: 600 }}>
            {busy ? 'Solving…' : 'Solve ▶'}
          </button>
          <button className="om-btn" disabled={!parsed.ok || busy} onClick={crossCheck} style={{ fontSize: '0.78rem' }}>
            Brute-force Oracle 对照（小规模）
          </button>
          {error && <div style={{ color: '#f87171', fontSize: '0.75rem' }}>{error}</div>}
          <div style={{ color: 'var(--text-3)', fontSize: '0.66rem', lineHeight: 1.6 }}>
            P0 组合拳：CP-SAT（单线程）+ 贪心构造（背包）。LLM 仅可"提议"，数学正确性由 CP-SAT 证明 + 独立验证器裁决。
            API: <code>{requestPath || '/api/v2/*'}</code>
          </div>
        </div>
      </div>

      {/* ---- results ---- */}
      {report && report.ok && (
        <div className="om-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <strong>Result · {report.problem_type}</strong>
            <span style={{ color: 'var(--text-2)', fontSize: '0.72rem' }}>
              total {report.total_seconds?.toFixed(2)}s · digest {report.problem_digest?.slice(0, 16)}…
            </span>
          </div>

          <table style={{ width: '100%', fontSize: '0.8rem', marginTop: 10, borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ color: 'var(--text-2)', textAlign: 'left' }}>
                <th style={th}>Solver</th><th style={th}>Status</th><th style={th}>Objective</th>
                <th style={th}>Bound</th><th style={th}>Time</th><th style={th}>验证</th>
              </tr>
            </thead>
            <tbody>
              {(report.entries ?? []).map((e) => (
                <tr key={e.solver} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={td}>{e.solver}</td>
                  <td style={td}><Pill text={`${e.status} · ${STATUS_ZH[e.status]}`} tone={STATUS_TONE[e.status]} dot /></td>
                  <td style={td}>{e.objective ?? '—'}</td>
                  <td style={td}>{e.bound ?? '—'}</td>
                  <td style={td}>{e.solve_seconds?.toFixed(3)}s</td>
                  <td style={td}>{e.valid ? '✓' : <span style={{ color: '#f87171' }}>✗ {e.violations?.[0]}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {report.best && (
            <div style={{ marginTop: 10, fontSize: '0.82rem' }}>
              Best: <strong>{report.best.solver}</strong> → objective <strong>{report.best.objective}</strong>
            </div>
          )}

          {/* mini gantt for jobshop */}
          {schedule.length > 0 && <MiniGantt rows={schedule} />}

          {/* trace */}
          <details style={{ marginTop: 10 }}>
            <summary style={{ cursor: 'pointer', color: 'var(--text-2)', fontSize: '0.78rem' }}>Agent trace（闭环步骤）</summary>
            <ol style={{ fontSize: '0.75rem', color: 'var(--text-2)', lineHeight: 1.8 }}>
              {(report.trace ?? []).map((s, i) => (
                <li key={i}>
                  {s.step}
                  {s.problem_type ? ` → ${s.problem_type}` : ''}
                  {s.solver ? ` · ${s.solver}` : ''}
                  {s.status ? ` · ${s.status}` : ''}
                  {s.valid === false ? ' · INVALID' : ''}
                </li>
              ))}
            </ol>
          </details>
        </div>
      )}

      {oracle && (
        <div className="om-card">
          <strong style={{ fontSize: '0.85rem' }}>Brute-force Oracle（独立于 CP-SAT）</strong>
          <pre style={{ fontSize: '0.72rem', color: 'var(--text-2)', whiteSpace: 'pre-wrap' }}>{oracle}</pre>
        </div>
      )}
    </div>
  )
}

function extractSchedule(report: SolveReport): SchedRow[] {
  const best = report.entries?.find((e) => e.solver === report.best?.solver) as unknown as
    | { solution?: { schedule?: SchedRow[] } }
    | undefined
  return best?.solution?.schedule ?? []
}

function MiniGantt({ rows }: { rows: SchedRow[] }) {
  const machines = [...new Set(rows.map((r) => r.machine))]
  const makespan = Math.max(...rows.map((r) => r.end))
  const colors = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#14b8a6', '#eab308', '#f472b6']
  const jobColor = (job: string) => {
    const i = Number(job.replace(/\D/g, '')) || 0
    return colors[i % colors.length]
  }
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ fontSize: '0.78rem', color: 'var(--text-2)', marginBottom: 6 }}>
        Makespan {makespan} · 机器互斥已验证
      </div>
      {machines.map((m) => (
        <div key={m} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <span style={{ width: 34, fontSize: '0.72rem', color: 'var(--text-2)' }}>{m}</span>
          <div style={{ position: 'relative', flex: 1, height: 18, background: 'rgba(148,163,184,0.08)', borderRadius: 4 }}>
            {rows.filter((r) => r.machine === m).map((r) => (
              <div
                key={r.op}
                title={`${r.op} (${r.job}) ${r.start}→${r.end}`}
                style={{
                  position: 'absolute',
                  left: `${(r.start / makespan) * 100}%`,
                  width: `${((r.end - r.start) / makespan) * 100}%`,
                  top: 2, bottom: 2, borderRadius: 3,
                  background: jobColor(r.job),
                  opacity: 0.85,
                }}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

const th = { padding: '6px 8px', fontWeight: 500 } as const
const td = { padding: '6px 8px' } as const
