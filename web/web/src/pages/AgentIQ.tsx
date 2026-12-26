import { useMemo, useState } from 'react'

import { Pill } from '../components/ui'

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

interface TraceStep {
  step: string
  solver?: string
  reason?: string
  budget_share?: number
  slice_seconds?: number
  status?: string
  objective?: number | null
  solve_seconds?: number
  termination_reason?: string
  valid?: boolean
  improved?: boolean
  det_used?: number
  wall_elapsed?: number
  problem_type?: string
  [k: string]: unknown
}

interface AgentReport {
  ok: boolean
  error?: string
  strategy?: string
  problem_type?: string
  stop_reason?: string
  best?: { solver: string; objective: number } | null
  trace?: TraceStep[]
  features?: Record<string, unknown>
  total_seconds?: number
}

const STOP_ZH: Record<string, string> = {
  proven: '已获证明，提前停止',
  budget_exhausted: '预算耗尽',
  agent_step_budget: 'Agent 步数上限',
  plan_completed: '计划执行完毕',
}

export function AgentIQPage() {
  const [ptype, setPtype] = useState('knapsack')
  const [payloadText, setPayloadText] = useState(() => JSON.stringify(EXAMPLES.knapsack, null, 2))
  const [budgetSec, setBudgetSec] = useState(8)
  const [data, setData] = useState<AgentReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const parsed = useMemo(() => {
    try { JSON.parse(payloadText); return true } catch { return false }
  }, [payloadText])

  function pickType(t: string) {
    setPtype(t)
    setPayloadText(JSON.stringify(EXAMPLES[t], null, 2))
    setData(null); setError(null)
  }

  async function run() {
    if (!parsed || busy) return
    setBusy(true); setError(null)
    try {
      const res = await fetch('/api/v2/solve', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          problem: JSON.parse(payloadText),
          budget: { max_wall_seconds: budgetSec },
          strategy: 'adaptive',
        }),
      })
      const json = await res.json()
      setData(json)
      if (!json.ok) setError(json.error ?? 'adaptive run failed')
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
          Optimind · Adaptive Policy (deterministic rules; no LLM autonomy claims)
        </div>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '1.35rem', margin: '4px 0 2px' }}>
          Agent Intelligence <span style={{ color: 'var(--text-2)', fontSize: '0.95rem', fontWeight: 400 }}>自适应决策透视</span>
        </h1>
        <div style={{ color: 'var(--text-2)', fontSize: '0.82rem' }}>
          展示智能体为何选择算法、每步拿到多少预算、何时切换、为何停止——全部来自真实执行 trace。
        </div>
      </header>

      <div className="om-card" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        {Object.keys(EXAMPLES).map((t) => (
          <button key={t} className="om-btn" onClick={() => pickType(t)}
            style={{ border: ptype === t ? '1px solid var(--accent, #2f6df6)' : '1px solid var(--border)', background: ptype === t ? 'rgba(47,109,246,0.08)' : undefined }}>
            {t}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <label style={{ fontSize: '0.8rem', color: 'var(--text-2)' }}>
          budget
          <input type="range" min={1} max={30} value={budgetSec} onChange={(e) => setBudgetSec(Number(e.target.value))} style={{ margin: '0 8px' }} />
          <span style={{ fontFamily: 'Space Grotesk, monospace' }}>{budgetSec}s</span>
        </label>
        <button className="om-btn" disabled={!parsed || busy} onClick={run} style={{ fontWeight: 600 }}>
          {busy ? 'Thinking…' : 'Run Adaptive Agent ▶'}
        </button>
        {error && <span style={{ color: '#f87171', fontSize: '0.75rem' }}>{error}</span>}
      </div>

      {data?.ok && (
        <>
          <div className="om-card" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <Pill text={`strategy: ${data.strategy}`} tone="ok" dot />
            <Pill text={`stop: ${STOP_ZH[data.stop_reason ?? ''] ?? data.stop_reason}`} tone="muted" />
            {data.best && <Pill text={`incumbent: ${data.best.objective} (${data.best.solver})`} tone="ok" />}
            <span style={{ color: 'var(--text-2)', fontSize: '0.72rem' }}>total {data.total_seconds?.toFixed(2)}s</span>
          </div>

          {data.features && (
            <div className="om-card">
              <strong style={{ fontSize: '0.85rem' }}>Instance Features（决策依据）</strong>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8, fontFamily: 'Space Grotesk, monospace', fontSize: '0.74rem', color: 'var(--text-2)' }}>
                {Object.entries(data.features).map(([k, v]) => (
                  <span key={k}>{k}={String(v)}</span>
                ))}
              </div>
            </div>
          )}

          <div className="om-card">
            <strong style={{ fontSize: '0.85rem' }}>Decision Timeline（真实 trace）</strong>
            <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(data.trace ?? []).map((s, i) => (
                <div key={i} style={{ borderLeft: '3px solid var(--accent, #2f6df6)', paddingLeft: 12, paddingTop: 2, paddingBottom: 2 }}>
                  <div style={{ fontSize: '0.8rem' }}>
                    <strong>{s.step}</strong>
                    {s.solver && <span> · {s.solver}</span>}
                    {s.status && <Pill text={String(s.status)} tone={s.status === 'OPTIMAL' ? 'ok' : s.status === 'FEASIBLE' ? 'muted' : 'warn'} />}
                    {s.objective != null && <span style={{ color: 'var(--text-2)' }}> · obj {String(s.objective)}</span>}
                  </div>
                  {s.reason && <div style={{ color: 'var(--text-2)', fontSize: '0.72rem' }}>选择原因: {s.reason}</div>}
                  {s.budget_share != null && (
                    <div style={{ color: 'var(--text-2)', fontSize: '0.72rem', fontFamily: 'Space Grotesk, monospace' }}>
                      share {Number(s.budget_share).toFixed(2)} → slice {String(s.slice_seconds)}s · wall {String(s.wall_elapsed)}s · det {String(s.det_used)}
                      {s.termination_reason ? ` · term=${s.termination_reason}` : ''}
                      {s.improved != null ? ` · improved=${s.improved}` : ''}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
