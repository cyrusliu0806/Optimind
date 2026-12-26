import { useMemo, useState } from 'react'

import { Pill } from '../components/ui'

const EXAMPLE_PROBLEM = {
  items: [
    { id: 'gpu-hour', weight: 12, value: 48 },
    { id: 'cryostat', weight: 7, value: 30 },
    { id: 'mass-spec', weight: 5, value: 22 },
    { id: 'cleanroom', weight: 9, value: 35 },
  ],
  capacity: 25,
}

// deliberately tampered: claims objective 200 but the items only sum to 135
// (gpu 48 + cryostat 30 = 78 weight 19; cleanroom adds 35/9 → 135, weight 28 > 25)
const EXAMPLE_SOLUTION_TAMPERED = { selected: ['gpu-hour', 'cleanroom'], objective: 200 }

interface VerifyData {
  ok: boolean
  error?: string
  problem_type?: string
  problem_digest?: string
  feasible?: boolean
  violations?: string[]
  verifier?: string
}

export function VerifyCenterPage() {
  const [problemText, setProblemText] = useState(() => JSON.stringify(EXAMPLE_PROBLEM, null, 2))
  const [solutionText, setSolutionText] = useState(() => JSON.stringify(EXAMPLE_SOLUTION_TAMPERED, null, 2))
  const [data, setData] = useState<VerifyData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const pOk = useMemo(() => { try { JSON.parse(problemText); return true } catch { return false } }, [problemText])
  const sOk = useMemo(() => { try { JSON.parse(solutionText); return true } catch { return false } }, [solutionText])

  async function verify() {
    if (busy || !pOk || !sOk) return
    setBusy(true); setError(null)
    try {
      const res = await fetch('/api/v2/verify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ problem: JSON.parse(problemText), solution: JSON.parse(solutionText) }),
      })
      const json = await res.json()
      setData(json)
      if (!json.ok) setError(json.error ?? 'verify failed')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function download() {
    if (!data) return
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `veriflow_v2_verification_${Date.now()}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <header>
        <div style={{ color: 'var(--text-2)', fontSize: '0.7rem', letterSpacing: '0.14em', textTransform: 'uppercase' }}>
          Optimind · Independent Verification
        </div>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '1.35rem', margin: '4px 0 2px' }}>
          Verification Center <span style={{ color: 'var(--text-2)', fontSize: '0.95rem', fontWeight: 400 }}>独立验证中心</span>
        </h1>
        <div style={{ color: 'var(--text-2)', fontSize: '0.82rem' }}>
          对任意候选解做独立复算（不读求解器状态）：约束逐项检查 + 目标值重算 + 哈希摘要。内置示例=伪造目标值 200 的解，验证器应拒绝。
        </div>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div className="om-card">
          <strong style={{ fontSize: '0.88rem' }}>Problem Instance</strong>
          <textarea value={problemText} onChange={(e) => setProblemText(e.target.value)} spellCheck={false}
            style={taStyle} />
          {!pOk && <div style={{ color: '#f87171', fontSize: '0.72rem' }}>invalid JSON</div>}
        </div>
        <div className="om-card">
          <strong style={{ fontSize: '0.88rem' }}>Candidate Solution</strong>
          <textarea value={solutionText} onChange={(e) => setSolutionText(e.target.value)} spellCheck={false}
            style={taStyle} />
          {!sOk && <div style={{ color: '#f87171', fontSize: '0.72rem' }}>invalid JSON</div>}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <button className="om-btn" disabled={!pOk || !sOk || busy} onClick={verify} style={{ fontWeight: 600 }}>
          {busy ? 'Verifying…' : 'Verify Independently ▶'}
        </button>
        {data?.ok && (
          <button className="om-btn" onClick={download} style={{ fontSize: '0.78rem' }}>
            下载验证记录 JSON
          </button>
        )}
        {error && <span style={{ color: '#f87171', fontSize: '0.75rem' }}>{error}</span>}
      </div>

      {data?.ok && (
        <div className="om-card">
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <Pill text={data.feasible ? 'FEASIBLE · 验证通过' : 'REJECTED · 验证拒绝'} tone={data.feasible ? 'ok' : 'danger'} dot />
            <Pill text={`type: ${data.problem_type}`} tone="muted" />
            <span style={{ color: 'var(--text-2)', fontSize: '0.72rem' }}>digest {data.problem_digest?.slice(0, 16)}…</span>
          </div>
          <div style={{ color: 'var(--text-2)', fontSize: '0.74rem', marginTop: 8 }}>{data.verifier}</div>
          {(data.violations?.length ?? 0) > 0 && (
            <ul style={{ margin: '10px 0 0', paddingLeft: 20, fontSize: '0.78rem', color: '#f87171' }}>
              {data.violations?.map((v, i) => <li key={i}>{v}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

const taStyle = {
  width: '100%', minHeight: 200, resize: 'vertical' as const, fontFamily: 'Space Grotesk, monospace',
  fontSize: '0.78rem', lineHeight: 1.5, borderRadius: 8, border: '1px solid var(--border)',
  background: 'rgba(2,6,23,0.55)', color: 'var(--text-1)', padding: 10, marginTop: 8,
}
