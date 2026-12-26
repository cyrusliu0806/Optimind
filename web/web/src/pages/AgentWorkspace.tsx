import { useEffect, useState } from 'react'

import { Pill } from '../components/ui'

// Agent Workspace：任务输入 → 执行轨迹 → 结果与独立验证（三区）。
// 全部数据来自真实后端 /api/v2/agent/*；无 Provider 时如实展示 Deterministic Mode。
// All data from the real backend; Deterministic Mode is shown honestly when no
// LLM provider is configured. No fabricated traces, no fake model calls.

interface Stage {
  stage: string
  status: string
  note?: string
  reason?: string
  error?: string
  problem_type?: string
  attempts?: number
  assumptions?: string[]
  clarifications?: string[]
  features?: Record<string, unknown>
  stop_reason?: string
  strategy?: string
  trace?: { step: string; solver?: string; reason?: string; slice_seconds?: number; status?: string; objective?: number | null; improved?: boolean }[]
  method?: string
  violations?: string[]
}

interface AgentTaskData {
  ok: boolean
  mode: string
  stages: Stage[]
  problem_type: string | null
  problem_digest: string | null
  best: { solver: string; objective: number } | null
  verified: boolean | null
  verification_violations: string[]
  stop_reason: string | null
  llm_usage: { calls?: number; tokens?: number }
  total_seconds: number
  failure: string | null
  error?: string
  detail?: string
}

interface Status {
  provider_configured: boolean
  mode: string
  model?: string
  protocol?: string
  key_fingerprint?: string
}

const STAGE_LABEL: Record<string, string> = {
  model: 'Understand & Model 语义建模',
  validate: 'Schema Validation 结构校验',
  solve: 'Deterministic Solve 确定性求解',
  verify: 'Independent Verification 独立验证',
}

export function AgentWorkspacePage() {
  const [text, setText] = useState('')
  const [payloadText, setPayloadText] = useState('')
  const [status, setStatus] = useState<Status | null>(null)
  const [data, setData] = useState<AgentTaskData | null>(null)
  const [busy, setBusy] = useState(false)
  const [useStructured, setUseStructured] = useState(false)

  useEffect(() => {
    fetch('/api/v2/agent/status')
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => setStatus({ provider_configured: false, mode: 'deterministic' }))
  }, [])

  async function run() {
    if (busy) return
    setBusy(true); setData(null)
    try {
      const body: Record<string, unknown> = {
        text,
        solve_wall_seconds: 5,
        llm_max_calls: 6,
        llm_max_tokens: 60000,
      }
      if (useStructured && payloadText.trim()) body.payload = JSON.parse(payloadText)
      const res = await fetch('/api/v2/agent/task', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      setData(await res.json())
    } catch (e) {
      setData({ ok: false, mode: 'deterministic', stages: [], problem_type: null, problem_digest: null, best: null, verified: null, verification_violations: [], stop_reason: null, llm_usage: {}, total_seconds: 0, failure: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const llmOn = status?.provider_configured === true

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '1.35rem', margin: '4px 0 2px' }}>
            Agent Workspace <span style={{ color: 'var(--text-2)', fontSize: '0.95rem', fontWeight: 400 }}>智能体工作台</span>
          </h1>
          <div style={{ color: 'var(--text-2)', fontSize: '0.82rem' }}>
            NL → math model → deterministic solve → independent verification. The LLM proposes; mathematics decides.
            LLM 只负责语义建模，正确性由 schema 与独立验证器裁决。
          </div>
        </div>
        <Pill
          text={llmOn ? `Provider: ${status?.model} · connected` : 'Deterministic Mode · no provider'}
          tone={llmOn ? 'ok' : 'muted'}
          dot
        />
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(320px, 2fr) 3fr', gap: 16, alignItems: 'start' }}>
        {/* ---- 左：任务输入 ---- */}
        <div className="om-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <strong style={{ fontSize: '0.88rem' }}>Task 任务输入</strong>
          {!useStructured && (
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="e.g. Knapsack with capacity 30: microscope w8 v40, centrifuge w12 v55, pipette w5 v20, sequencer w10 v45, oven w7 v32 — maximize value."
              spellCheck={false}
              style={ta}
            />
          )}
          {useStructured && (
            <textarea
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              placeholder='{"items": [...], "capacity": 25}  — structured instance (Deterministic Mode)'
              spellCheck={false}
              style={ta}
            />
          )}
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.76rem', color: 'var(--text-2)' }}>
            <input type="checkbox" checked={useStructured} onChange={(e) => setUseStructured(e.target.checked)} />
            structured instance mode 结构化实例模式（跳过 LLM 建模）
          </label>
          <button className="om-btn" onClick={run} disabled={busy || (!useStructured && !text.trim()) || (useStructured && !payloadText.trim())} style={{ fontWeight: 600, background: 'var(--accent)', color: '#00363d', borderColor: 'transparent' }}>
            {busy ? 'Agent running…' : 'Run Agent ▶'}
          </button>
          <div style={{ color: 'var(--text-3)', fontSize: '0.66rem', lineHeight: 1.6 }}>
            LLM calls ≤6 · tokens ≤60k · solve wall ≤5s（硬预算）。LLM 输出必须通过 pydantic schema；
            可行性由独立验证器复算，最优性只由求解器证明声明。
          </div>
        </div>

        {/* ---- 右：执行轨迹 + 证据 ---- */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {data && (
            <>
              <div className="om-card" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <Pill text={data.mode} tone={data.ok ? 'ok' : 'danger'} dot />
                {data.problem_type && <Pill text={data.problem_type} tone="muted" />}
                {data.best && <Pill text={`objective ${data.best.objective} (${data.best.solver})`} tone="ok" />}
                {data.verified === true && <Pill text="INDEPENDENTLY VERIFIED" tone="ok" />}
                {data.verified === false && <Pill text="VERIFICATION REJECTED" tone="danger" />}
                <span style={{ color: 'var(--text-2)', fontSize: '0.72rem', fontFamily: 'var(--font-mono)' }}>
                  {data.total_seconds}s{data.llm_usage.calls ? ` · llm ${data.llm_usage.calls} calls / ${data.llm_usage.tokens} tok` : ''}
                </span>
              </div>

              {(data.verification_violations.length > 0 || data.failure) && (
                <div className="om-card" style={{ border: '1px solid var(--red)', fontSize: '0.78rem' }}>
                  ⚠️ {data.failure ?? 'violations'}{data.detail ? ` — ${data.detail}` : ''}
                  {data.verification_violations.length > 0 && (
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: 'var(--red)' }}>
                      {data.verification_violations.map((v, i) => <li key={i}>{v}</li>)}
                    </ul>
                  )}
                </div>
              )}

              {data.stages.some((s) => s.stage === 'model' && s.clarifications?.length) && (
                <div className="om-card" style={{ border: '1px solid var(--amber)', fontSize: '0.78rem' }}>
                  <strong>Clarifications needed 需要澄清：</strong>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {data.stages.find((s) => s.clarifications?.length)?.clarifications?.map((q, i) => <li key={i}>{q}</li>)}
                  </ul>
                </div>
              )}

              <div className="om-card">
                <strong style={{ fontSize: '0.88rem' }}>Execution trace 执行轨迹</strong>
                <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {data.stages.map((s, i) => (
                    <div key={i} style={{ borderLeft: '3px solid var(--accent)', paddingLeft: 12 }}>
                      <div style={{ fontSize: '0.8rem' }}>
                        <strong>{STAGE_LABEL[s.stage] ?? s.stage}</strong>
                        <Pill text={s.status} tone={s.status === 'ok' ? 'ok' : s.status === 'llm_call' ? 'muted' : s.status === 'structured_input' ? 'muted' : 'danger'} />
                      </div>
                      {s.problem_type && <div style={{ color: 'var(--text-2)', fontSize: '0.72rem' }}>type: {s.problem_type}</div>}
                      {s.features && (
                        <div style={{ color: 'var(--text-3)', fontSize: '0.68rem', fontFamily: 'var(--font-mono)', marginTop: 2 }}>
                          {Object.entries(s.features).map(([k, v]) => `${k}=${String(v)}`).join(' · ')}
                        </div>
                      )}
                      {s.trace?.map((t, j) => (
                        <div key={j} style={{ color: 'var(--text-2)', fontSize: '0.72rem', fontFamily: 'var(--font-mono)', marginTop: 2 }}>
                          {t.step}{t.solver ? ` · ${t.solver}` : ''}{t.status ? ` · ${t.status}` : ''}{t.objective != null ? ` · obj ${t.objective}` : ''}{t.improved === false ? ' · no-improve' : ''}
                        </div>
                      ))}
                      {s.method && <div style={{ color: 'var(--text-2)', fontSize: '0.72rem' }}>{s.method}</div>}
                      {s.reason && <div style={{ color: 'var(--text-2)', fontSize: '0.72rem' }}>reason: {s.reason}</div>}
                      {s.error && <div style={{ color: 'var(--red)', fontSize: '0.72rem' }}>{s.error}</div>}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
          {!data && (
            <div className="om-card" style={{ color: 'var(--text-2)', fontSize: '0.78rem', lineHeight: 1.7 }}>
              {llmOn
                ? 'Provider connected: natural-language requests are converted to a strict math model, validated, solved by the adaptive portfolio, and independently verified — in that order, with hard budgets.'
                : 'No LLM provider configured — Deterministic Mode: switch to structured instance mode (checkbox) to solve directly. Configure OPTIMIND_V2_LLM_CONFIG to enable natural-language modeling.'}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

const ta = {
  width: '100%', minHeight: 150, resize: 'vertical' as const, fontFamily: 'var(--font-mono)',
  fontSize: '0.78rem', lineHeight: 1.5, borderRadius: 8, border: '1px solid var(--border)',
  background: 'var(--bg)', color: 'var(--text)', padding: 10,
}
