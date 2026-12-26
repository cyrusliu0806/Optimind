import { useMemo, useState } from 'react'

import { Pill } from '../components/ui'

type Mode = 'portfolio' | 'benchmark'

const ALGOS: Record<string, string[]> = {
  knapsack: ['cp-sat', 'greedy-ratio', 'dp-exact', 'local-search'],
  assignment: ['cp-sat', 'hungarian'],
  jobshop: ['cp-sat', 'spt-dispatch', 'lpt-dispatch', 'local-search-swap'],
}

const EXAMPLES: Record<string, object> = {
  knapsack: {
    items: [
      { id: 'gpu-hour', weight: 12, value: 48 },
      { id: 'cryostat', weight: 7, value: 30 },
      { id: 'mass-spec', weight: 5, value: 22 },
      { id: 'cleanroom', weight: 9, value: 35 },
      { id: 'wind-tunnel', weight: 15, value: 52 },
      { id: 'centrifuge', weight: 6, value: 24 },
    ],
    capacity: 25,
  },
  assignment: {
    agent_ids: ['a1', 'a2', 'a3', 'a4'],
    task_ids: ['t1', 't2', 't3', 't4'],
    costs: [
      [4, 6, 9, 7],
      [5, 3, 8, 6],
      [7, 5, 4, 8],
      [6, 8, 5, 3],
    ],
    agent_capacity: 1,
  },
  jobshop: {
    machines: ['m1', 'm2', 'm3'],
    jobs: [
      { id: 'j1', operations: [{ id: 'o1a', machine: 'm1', duration: 5 }, { id: 'o1b', machine: 'm2', duration: 8 }] },
      { id: 'j2', operations: [{ id: 'o2a', machine: 'm2', duration: 6 }, { id: 'o2b', machine: 'm3', duration: 4 }] },
      { id: 'j3', operations: [{ id: 'o3a', machine: 'm3', duration: 7 }, { id: 'o3b', machine: 'm1', duration: 3 }] },
    ],
  },
}

interface Entry {
  solver: string
  status: string
  objective: number | null
  bound: number | null
  gap: number | null
  solve_seconds: number
  termination_reason: string | null
  certificate: string | null
  valid: boolean
  violations: string[]
  allocated_budget_seconds: number | null
}

interface ArenaData {
  ok: boolean
  error?: string
  mode?: Mode
  entries?: Entry[]
  best?: { solver: string; objective: number } | null
  consistency_violations?: string[]
  total_seconds?: number
}

const STATUS_TONE: Record<string, 'ok' | 'muted' | 'warn' | 'danger'> = {
  OPTIMAL: 'ok', FEASIBLE: 'muted', UNKNOWN: 'warn', TIMEOUT: 'warn',
  PROVEN_INFEASIBLE: 'danger', INVALID_SOLUTION: 'danger',
}

export function ArenaPage() {
  const [ptype, setPtype] = useState('knapsack')
  const [mode, setMode] = useState<Mode>('benchmark')
  const [algos, setAlgos] = useState<string[]>(ALGOS.knapsack)
  const [payloadText, setPayloadText] = useState(() => JSON.stringify(EXAMPLES.knapsack, null, 2))
  const [budgetSec, setBudgetSec] = useState(6)
  const [data, setData] = useState<ArenaData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const parsed = useMemo(() => {
    try { JSON.parse(payloadText); return true } catch { return false }
  }, [payloadText])

  function pickType(t: string) {
    setPtype(t)
    setAlgos(ALGOS[t])
    setPayloadText(JSON.stringify(EXAMPLES[t], null, 2))
    setData(null); setError(null)
  }

  function toggleAlgo(a: string) {
    setAlgos((cur) => (cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a]))
  }

  async function run() {
    if (!parsed || busy || algos.length === 0) return
    setBusy(true); setError(null)
    try {
      const res = await fetch('/api/v2/arena', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          problem: JSON.parse(payloadText),
          budget: { max_wall_seconds: budgetSec },
          mode, algorithms: algos,
        }),
      })
      const json = await res.json()
      setData(json)
      if (!json.ok) setError(json.error ?? 'arena failed')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <header>
        <div style={{ color: 'var(--text-2)', fontSize: '0.7rem', letterSpacing: '0.14em', textTransform: 'uppercase' }}>
          Optimind · Optimization Workspace
        </div>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '1.35rem', margin: '4px 0 2px' }}>
          Algorithm Arena <span style={{ color: 'var(--text-2)', fontSize: '0.95rem', fontWeight: 400 }}>算法竞技场</span>
        </h1>
        <div style={{ color: 'var(--text-2)', fontSize: '0.82rem' }}>
          Benchmark 模式=每算法独立等额预算（科研公平对照）；Portfolio 模式=共享总预算（实际决策）。
        </div>
      </header>

      <div className="om-card" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        {Object.keys(ALGOS).map((t) => (
          <button key={t} className="om-btn" onClick={() => pickType(t)}
            style={{ border: ptype === t ? '1px solid var(--accent, #2f6df6)' : '1px solid var(--border)', background: ptype === t ? 'rgba(47,109,246,0.08)' : undefined }}>
            {t}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        {(['benchmark', 'portfolio'] as Mode[]).map((m) => (
          <button key={m} className="om-btn" onClick={() => setMode(m)}
            style={{ border: mode === m ? '1px solid var(--accent, #2f6df6)' : '1px solid var(--border)' }}>
            {m === 'benchmark' ? 'Benchmark 等额对照' : 'Portfolio 共享预算'}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 300px', gap: 16 }}>
        <div className="om-card">
          <strong style={{ fontSize: '0.88rem' }}>Problem Instance</strong>
          <textarea value={payloadText} onChange={(e) => setPayloadText(e.target.value)} spellCheck={false}
            style={{ width: '100%', minHeight: 200, resize: 'vertical', fontFamily: 'Space Grotesk, monospace', fontSize: '0.78rem', lineHeight: 1.5, borderRadius: 8, border: '1px solid var(--border)', background: 'rgba(2,6,23,0.55)', color: 'var(--text-1)', padding: 10, marginTop: 8 }} />
        </div>
        <div className="om-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <strong style={{ fontSize: '0.88rem' }}>Algorithms</strong>
          {ALGOS[ptype].map((a) => (
            <label key={a} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.82rem' }}>
              <input type="checkbox" checked={algos.includes(a)} onChange={() => toggleAlgo(a)} /> {a}
            </label>
          ))}
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <strong style={{ fontSize: '0.82rem' }}>Total budget</strong>
            <input type="range" min={1} max={60} value={budgetSec} onChange={(e) => setBudgetSec(Number(e.target.value))} style={{ width: '100%' }} />
            <div style={{ fontFamily: 'Space Grotesk, monospace', fontSize: '0.8rem' }}>
              {budgetSec}s{mode === 'benchmark' && algos.length > 0 ? ` → ${(budgetSec / algos.length).toFixed(1)}s / algo` : ''}
            </div>
          </div>
          <button className="om-btn" disabled={!parsed || busy || algos.length === 0} onClick={run} style={{ fontWeight: 600 }}>
            {busy ? 'Running…' : 'Run Arena ▶'}
          </button>
          {error && <div style={{ color: '#f87171', fontSize: '0.75rem' }}>{error}</div>}
        </div>
      </div>

      {data?.ok && (
        <div className="om-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <strong>Arena Result · {data.mode}</strong>
            <span style={{ color: 'var(--text-2)', fontSize: '0.72rem' }}>total {data.total_seconds?.toFixed(2)}s</span>
          </div>
          {(data.consistency_violations?.length ?? 0) > 0 && (
            <div style={{ marginTop: 8, border: '1px solid #b95a58', background: 'rgba(185,90,88,0.12)', borderRadius: 8, padding: 10, fontSize: '0.78rem' }}>
              ⚠️ 一致性矛盾（claimed-OPTIMAL 与已验证可行解冲突，绝不静默）：{data.consistency_violations?.join(' | ')}
            </div>
          )}
          <table style={{ width: '100%', fontSize: '0.78rem', marginTop: 10, borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ color: 'var(--text-2)', textAlign: 'left' }}>
                <th style={th}>Solver</th><th style={th}>Status</th><th style={th}>Objective</th>
                <th style={th}>Gap</th><th style={th}>Time</th><th style={th}>Termination</th>
                <th style={th}>Slice</th><th style={th}>验证</th>
              </tr>
            </thead>
            <tbody>
              {(data.entries ?? []).map((e) => (
                <tr key={e.solver} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={td}>{e.solver}</td>
                  <td style={td}><Pill text={e.status} tone={STATUS_TONE[e.status] ?? 'muted'} dot /></td>
                  <td style={td}>{e.objective ?? '—'}</td>
                  <td style={td}>{e.gap != null ? `${(e.gap * 100).toFixed(2)}%` : '—'}</td>
                  <td style={td}>{e.solve_seconds?.toFixed(3)}s</td>
                  <td style={td}>{e.termination_reason ?? '—'}</td>
                  <td style={td}>{e.allocated_budget_seconds != null ? `${e.allocated_budget_seconds}s` : 'shared'}</td>
                  <td style={td}>{e.valid ? '✓' : <span style={{ color: '#f87171' }}>✗</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.best && (
            <div style={{ marginTop: 10, fontSize: '0.82rem' }}>
              Winner: <strong>{data.best.solver}</strong> → <strong>{data.best.objective}</strong>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

const th = { padding: '6px 8px', fontWeight: 500 } as const
const td = { padding: '6px 8px' } as const
