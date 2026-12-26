import { useState } from 'react'

import type { Snapshot } from '../lib/api'
import { api, solveView } from '../lib/api'
import { Icon } from '../lib/icons'
import { Note, PageHeader, Pill, Spinner } from '../components/ui'

const ORIGIN_LABEL: Record<string, string> = {
  initial: '初始计划',
  replan: '动态重排',
  repair: '授权修复',
  agent: '智能体编排',
}

const STATUS_LABEL: Record<string, string> = {
  CANDIDATE: '待审批',
  APPROVED: '已批准',
  SUPERSEDED: '已被取代',
  REJECTED: '已拒绝',
}

const STATUS_TONE: Record<string, 'ok' | 'warn' | 'danger' | 'muted'> = {
  CANDIDATE: 'warn',
  APPROVED: 'ok',
  SUPERSEDED: 'muted',
  REJECTED: 'danger',
}

const EVENT_LABEL: Record<string, string> = {
  TASK_STARTED: '任务开始',
  TASK_COMPLETED: '任务完成',
  TASK_DELAYED: '任务延迟',
  TASK_CANCELLED: '任务取消',
  MACHINE_DOWN: '设备故障',
  MACHINE_RECOVERED: '设备恢复',
}

export function EvidencePage({ snapshot }: { snapshot: Snapshot }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const workflow = snapshot.workflow
  const execution = snapshot.execution
  const protocols = snapshot.instance.protocol_dependencies ?? []
  const solve = snapshot.results.effective ?? snapshot.results.solve
  const view = solveView(solve)

  async function exportEvidence() {
    setBusy(true)
    setError(null)
    try {
      const data = await api.executionExport()
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `veriflow-evidence-${new Date().toISOString().slice(0, 10)}.json`
      anchor.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        kicker="Evidence & compliance"
        title="决策证据"
        subtitle="求解依据、约束来源、审批谱系与执行证据链全部可回溯；报告可导出审计。"
        chips={
          <>
            <Pill text={view.headline} tone={view.tone === 'ok' ? 'ok' : 'muted'} dot={view.tone === 'ok'} />
            {workflow?.current_version ? (
              <Pill text={`有效计划 V${workflow.current_version}`} tone="ok" dot />
            ) : (
              <Pill text="尚无批准版本" tone="warn" />
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-5" style={{ alignItems: 'start', marginBottom: 20 }}>
        {/* ---- 版本谱系与审批记录 ---- */}
        <section className="om-card">
          <h2 style={cardTitle}>计划版本谱系与审批记录</h2>
          {!workflow?.versions.length && (
            <Note>
              <Icon name="alert" size={18} />
              <span>尚无计划版本。初始计划、动态重排与授权修复在此形成可审计的谱系。</span>
            </Note>
          )}
          {workflow && workflow.versions.length > 0 && (
            <table className="om-table">
              <thead>
                <tr>
                  <th>版本</th>
                  <th>来源</th>
                  <th>状态</th>
                  <th>Makespan</th>
                  <th>验证 / 证明</th>
                </tr>
              </thead>
              <tbody>
                {workflow.versions.map((version) => (
                  <tr key={version.version}>
                    <td>
                      <strong>V{version.version}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>{version.label}</div>
                    </td>
                    <td>{ORIGIN_LABEL[version.origin] ?? version.origin}</td>
                    <td>
                      <Pill
                        text={STATUS_LABEL[version.status] ?? version.status}
                        tone={STATUS_TONE[version.status] ?? 'muted'}
                      />
                    </td>
                    <td>{version.makespan_slots ?? '—'}</td>
                    <td>
                      {version.solution_valid ? '验证通过' : '验证未通过'}
                      {version.proven_optimal && ' · 已证明最优'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {workflow && workflow.frozen_entries > 0 && (
            <div style={{ fontSize: 12.5, color: 'var(--text-3)', marginTop: 8 }}>
              已冻结执行事实 {workflow.frozen_entries} 项：已开始的实验不会被后续重排悄悄改动。
            </div>
          )}
        </section>

        {/* ---- 执行证据链 ---- */}
        <section className="om-card">
          <h2 style={cardTitle}>执行证据链</h2>
          {execution?.evidence ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              <Pill text={`证据格式 ${execution.evidence.format}`} />
              <Pill text={`链上条目 ${execution.evidence.count}`} tone={execution.evidence.count ? 'ok' : 'warn'} />
            </div>
          ) : (
            <div style={{ fontSize: '0.85rem', color: 'var(--text-2)' }}>尚无执行证据。</div>
          )}
          {execution?.evidence?.chain_tail && (
            <div style={{ fontSize: 12.5, color: 'var(--text-3)', marginBottom: 12, wordBreak: 'break-all' }}>
              哈希链尾：{execution.evidence.chain_tail.slice(0, 32)}…
            </div>
          )}
          {!execution?.events.length && (
            <Note>
              <Icon name="alert" size={18} />
              <span>尚无执行事件。在「实验执行」页登记的事件会逐条进入带哈希链的证据记录。</span>
            </Note>
          )}
          {execution && execution.events.length > 0 && (
            <table className="om-table">
              <thead>
                <tr>
                  <th>槽</th>
                  <th>事件</th>
                  <th>对象</th>
                  <th>来源</th>
                </tr>
              </thead>
              <tbody>
                {execution.events.map((event) => (
                  <tr key={event.event_id}>
                    <td>{event.event_slot}</td>
                    <td>{EVENT_LABEL[event.event_type] ?? event.event_type}</td>
                    <td>{event.task_id ?? event.machine_id ?? '—'}</td>
                    <td style={{ fontSize: 12, color: 'var(--text-3)' }}>{event.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <div className="grid grid-cols-2 gap-5" style={{ alignItems: 'start' }}>
        {/* ---- 约束来源 ---- */}
        <section className="om-card">
          <h2 style={cardTitle}>约束来源（规程可追溯）</h2>
          {!protocols.length && (
            <Note>
              <Icon name="alert" size={18} />
              <span>当前实例没有登记规程等待窗口。规程约束（来自实验 SOP）在「任务与资源」页录入时必须注明来源。</span>
            </Note>
          )}
          {protocols.length > 0 && (
            <table className="om-table">
              <thead>
                <tr>
                  <th>前序 → 后续</th>
                  <th>等待窗口（槽）</th>
                  <th>来源</th>
                </tr>
              </thead>
              <tbody>
                {protocols.map((protocol) => (
                  <tr key={`${protocol.predecessor_id}-${protocol.successor_id}`}>
                    <td>
                      {protocol.predecessor_id} → {protocol.successor_id}
                    </td>
                    <td>
                      {protocol.min_lag_slots} ≤ 间隔
                      {protocol.max_lag_slots !== null ? ` ≤ ${protocol.max_lag_slots}` : '（无上限）'}
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--text-3)' }}>
                      {protocol.source_reference ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 8 }}>
            规程等待窗口与硬截止不参与自动放宽；任何调整都必须经你授权（见「冲突诊断」）。
          </div>
        </section>

        {/* ---- 求解依据 + 导出 ---- */}
        <section className="om-card">
          <h2 style={cardTitle}>求解依据与报告导出</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Pill text={view.headline} tone={view.tone === 'ok' ? 'ok' : 'muted'} dot={view.tone === 'ok'} />
              {solve && <Pill text={`Makespan ${solve.makespan_slots ?? '—'} 槽`} />}
              {solve && <Pill text={`求解 ${solve.wall_time_seconds}s`} />}
            </div>
            <ul style={listStyle}>
              <li>最优性证明：CP-SAT 求解器给出；可行性由独立验证器（不依赖求解器代码路径）逐条复核。</li>
              <li>授权修复：三阶段字典序（代价 → 完工 → 扰动）逐级证明，授权集合之外的动作一律拒绝。</li>
              <li>智能体：工具调用轨迹与数值结论全部来自服务端真实执行，可审计。</li>
            </ul>
          </div>
          {snapshot.agent_runs.length > 0 && (
            <div style={{ marginBottom: 14 }}>
              <div style={subLabel}>智能体运行史（可审计）</div>
              {snapshot.agent_runs.slice(0, 5).map((run) => (
                <div key={run.run_id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.8rem', marginBottom: 4 }}>
                  <code style={codeStyle}>{run.run_id.slice(0, 8)}</code>
                  <span>{run.goal.slice(0, 30)}</span>
                  <Pill text={`${run.tools_used.length} 工具`} />
                </div>
              ))}
            </div>
          )}
          {error && (
            <Note tone="danger">
              <Icon name="alert" size={18} />
              <span>{error}</span>
            </Note>
          )}
          <button className="om-btn om-btn-primary" onClick={exportEvidence} disabled={busy}>
            {busy ? <Spinner /> : <Icon name="download" size={15} />}
            导出执行证据报告（JSON）
          </button>
        </section>
      </div>
    </>
  )
}

const cardTitle = {
  fontFamily: 'var(--font-display)',
  fontSize: '1.05rem',
  fontWeight: 600,
  margin: '0 0 12px',
} as const

const subLabel = {
  fontSize: '0.78rem',
  color: 'var(--text-2)',
  fontWeight: 600,
  marginBottom: 6,
} as const

const listStyle = {
  listStyle: 'disc',
  margin: 0,
  padding: '0 0 0 18px',
  fontSize: '0.83rem',
  color: 'var(--text-2)',
  display: 'flex',
  flexDirection: 'column',
  gap: 5,
} as const

const codeStyle = {
  fontFamily: 'Space Grotesk, monospace',
  fontSize: '0.76rem',
  background: 'rgba(148,163,184,0.1)',
  padding: '1px 6px',
  borderRadius: 6,
} as const
