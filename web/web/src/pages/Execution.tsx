import { useMemo, useState } from 'react'

import type { ExecutionEventType, Snapshot } from '../lib/api'
import { api } from '../lib/api'
import { Icon } from '../lib/icons'
import { Note, PageHeader, Pill, Spinner } from '../components/ui'

const EVENT_TYPES: { key: ExecutionEventType; label: string; icon: string }[] = [
  { key: 'TASK_STARTED', label: '任务开始', icon: 'activity' },
  { key: 'TASK_COMPLETED', label: '任务完成', icon: 'check' },
  { key: 'TASK_DELAYED', label: '任务延期', icon: 'clock' },
  { key: 'TASK_CANCELLED', label: '任务取消', icon: 'alert' },
  { key: 'MACHINE_DOWN', label: '设备故障', icon: 'wrench' },
  { key: 'MACHINE_RECOVERED', label: '设备恢复', icon: 'refresh' },
]

const STATUS_TONE: Record<string, 'muted' | 'ok' | 'warn' | 'danger'> = {
  PENDING: 'muted',
  DELAYED: 'warn',
  RUNNING: 'ok',
  COMPLETED: 'ok',
  CANCELLED: 'danger',
}

const STATUS_LABEL: Record<string, string> = {
  PENDING: '待执行',
  DELAYED: '已延期',
  RUNNING: '执行中',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
}

function eventLabel(type: string) {
  return EVENT_TYPES.find((item) => item.key === type)?.label ?? type
}

export function ExecutionPage({
  snapshot,
  onSnapshot,
  onNavigate,
}: {
  snapshot: Snapshot
  onSnapshot: (next: Snapshot) => void
  onNavigate: (page: string) => void
}) {
  const [eventType, setEventType] = useState<ExecutionEventType>('TASK_STARTED')
  const [slot, setSlot] = useState(0)
  const [taskId, setTaskId] = useState(snapshot.instance.tasks[0]?.task_id ?? '')
  const [machineId, setMachineId] = useState(snapshot.instance.machines[0]?.machine_id ?? '')
  const [forecast, setForecast] = useState<number | ''>('')
  const [busy, setBusy] = useState<'append' | 'replan' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const solve = snapshot.results.effective ?? snapshot.results.solve
  const execution = snapshot.execution
  const replay = execution?.replay ?? null
  const pending = execution?.pending_decision ?? null
  const replanResult = execution?.replan_result ?? null
  const workflow = snapshot.workflow

  async function workflowAction(action: 'start' | 'propose' | 'approve' | 'reject', version?: number) {
    setBusy('replan')
    setError(null)
    try {
      if (action === 'start') onSnapshot(await api.workflowStart())
      if (action === 'propose') onSnapshot(await api.workflowProposeReplan({ max_time_seconds: 10 }))
      const revision = snapshot.workspace_revision
      if (action === 'approve' && version !== undefined)
        onSnapshot(await api.workflowApprove(version, revision))
      if (action === 'reject' && version !== undefined)
        onSnapshot(await api.workflowReject(version, revision))
    } catch (err) {
      setError(String((err as Error).message))
    } finally {
      setBusy(null)
    }
  }

  const needsTask = eventType.startsWith('TASK_')
  const needsMachine = ['TASK_STARTED', 'MACHINE_DOWN', 'MACHINE_RECOVERED'].includes(eventType)
  const needsForecast = eventType === 'TASK_DELAYED' || eventType === 'MACHINE_DOWN'
  const forecastLabel = eventType === 'TASK_DELAYED' ? '最早可开始槽' : '预计恢复槽（可选）'

  const lastSlot = useMemo(() => {
    if (!execution?.events.length) return 0
    return Math.max(...execution.events.map((event) => event.event_slot))
  }, [execution])

  async function append() {
    setBusy('append')
    setError(null)
    try {
      const body: Parameters<typeof api.executionEvent>[0] = {
        event_type: eventType,
        event_slot: slot,
      }
      if (needsTask) body.task_id = taskId
      if (needsMachine) body.machine_id = machineId
      if (needsForecast && forecast !== '') {
        if (eventType === 'TASK_DELAYED') body.not_before_slot = Number(forecast)
        else body.expected_recovery_slot = Number(forecast)
      }
      onSnapshot(await api.executionEvent(body))
    } catch (err) {
      setError(String((err as Error).message))
    } finally {
      setBusy(null)
    }
  }

  async function runReplan() {
    setBusy('replan')
    setError(null)
    try {
      onSnapshot(await api.executionReplan({ now_slot: lastSlot, max_time_seconds: 10 }))
    } catch (err) {
      setError(String((err as Error).message))
    } finally {
      setBusy(null)
    }
  }

  async function exportEvidence() {
    try {
      const evidenceDocument = await api.executionExport()
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(evidenceDocument, null, 2)], { type: 'application/json' }),
      )
      const anchor = window.document.createElement('a')
      anchor.href = url
      anchor.download = 'veriflow_execution_log.json'
      anchor.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(String((err as Error).message))
    }
  }

  if (!solve?.schedule.length) {
    return (
      <>
        <PageHeader
          kicker="Experiment execution tracking"
          title="实验执行追踪"
          subtitle="追加式事件日志记录真实执行；计划状态与执行事实分离，证据可导出核验。"
        />
        <Note tone="warn">
          <Icon name="alert" size={18} />
          <span>
            执行追踪需要一个已通过独立验证的排程计划作为对照。
            <button className="om-btn" style={{ marginLeft: 10, padding: '3px 12px', fontSize: 12.5 }} onClick={() => onNavigate('schedule')}>
              前往智能排程
            </button>
          </span>
        </Note>
      </>
    )
  }

  return (
    <>
      <PageHeader
        kicker="Experiment execution tracking"
        title="实验执行追踪"
        subtitle="追加式事件日志记录真实执行；计划状态与执行事实分离，证据可导出核验。"
        chips={
          <>
            <Pill text={`事件 ${execution?.evidence.count ?? 0} 条`} />
            {replay && <Pill text={`回放至槽 ${replay.now_slot}`} />}
            <Pill text="哈希链防篡改检测" tone="muted" />
          </>
        }
      />

      <div className="grid grid-cols-[1fr_360px] gap-5" style={{ alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* ---- 事件录入 ---- */}
          <section className="om-card">
            <h2 style={cardTitle}>记录执行事件</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
              {EVENT_TYPES.map((type) => (
                <button
                  key={type.key}
                  className={`om-choice ${eventType === type.key ? 'selected' : ''}`}
                  style={{ width: 'auto', padding: '7px 14px' }}
                  onClick={() => {
                    setEventType(type.key)
                    setForecast('')
                  }}
                >
                  <Icon name={type.icon} size={15} />
                  {type.label}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div style={{ width: 130 }}>
                <label className="om-label" htmlFor="ev-slot">发生槽</label>
                <input id="ev-slot" className="om-input" type="number" min={lastSlot} value={slot}
                  onChange={(event) => setSlot(Number(event.target.value))} />
              </div>
              {needsTask && (
                <div style={{ width: 150 }}>
                  <label className="om-label" htmlFor="ev-task">任务</label>
                  <select id="ev-task" className="om-select" value={taskId}
                    onChange={(event) => setTaskId(event.target.value)}>
                    {snapshot.instance.tasks.map((task) => (
                      <option key={task.task_id} value={task.task_id}>{task.task_id} · {task.name}</option>
                    ))}
                  </select>
                </div>
              )}
              {needsMachine && (
                <div style={{ width: 160 }}>
                  <label className="om-label" htmlFor="ev-machine">设备</label>
                  <select id="ev-machine" className="om-select" value={machineId}
                    onChange={(event) => setMachineId(event.target.value)}>
                    {snapshot.instance.machines.map((machine) => (
                      <option key={machine.machine_id} value={machine.machine_id}>
                        {machine.name}（{machine.machine_id}）
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {needsForecast && (
                <div style={{ width: 150 }}>
                  <label className="om-label" htmlFor="ev-forecast">{forecastLabel}</label>
                  <input id="ev-forecast" className="om-input" type="number" min={slot}
                    value={forecast}
                    onChange={(event) => setForecast(event.target.value === '' ? '' : Number(event.target.value))} />
                </div>
              )}
              <button className="om-btn om-btn-primary" style={{ height: 42 }} onClick={append} disabled={busy !== null}>
                {busy === 'append' ? <Spinner /> : <Icon name="check" size={16} />}
                追加事件
              </button>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 10 }}>
              事件按时间顺序追加，整包回放校验；非法状态转换、未知任务/设备、时间倒退都会被拒绝且不留痕迹。
            </div>
          </section>

          {/* ---- 执行事实（回放） ---- */}
          {replay && (
            <section className="om-card" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>执行事实 vs 计划（回放核验）</strong>
                <Pill text={`冲突 ${replay.conflicts.length} 项`} tone={replay.conflicts.length ? 'warn' : 'ok'} />
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table className="om-table">
                  <thead>
                    <tr>
                      <th>任务</th>
                      <th>计划（设备 · 槽）</th>
                      <th>实际（设备 · 槽）</th>
                      <th>状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {replay.tasks.map((task) => {
                      const deviated =
                        task.actual_start_slot !== null &&
                        (task.actual_start_slot !== task.planned.start_slot ||
                          task.actual_machine_id !== task.planned.machine_id ||
                          (task.actual_end_slot !== null && task.actual_end_slot !== task.planned.end_slot))
                      return (
                        <tr key={task.task_id}>
                          <td style={{ fontWeight: 600 }}>{task.task_id}</td>
                          <td>{task.planned.machine_id} · {task.planned.start_slot}–{task.planned.end_slot}</td>
                          <td>
                            {task.actual_start_slot === null
                              ? '—'
                              : `${task.actual_machine_id} · ${task.actual_start_slot}–${task.actual_end_slot ?? task.expected_end_slot ?? '?'}`}
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <Pill text={STATUS_LABEL[task.status] ?? task.status} tone={STATUS_TONE[task.status] ?? 'muted'} />
                              {deviated && <Pill text="偏离计划" tone="warn" />}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {replay.conflicts.length > 0 && (
                <div style={{ padding: '12px 18px', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {replay.conflicts.map((conflict, index) => (
                    <div key={index} style={{ fontSize: '0.8rem', color: 'var(--text-2)' }}>
                      <code style={codeStyle}>{conflict.code}</code> {conflict.message}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* ---- 事件重排结果 ---- */}
          {replanResult && (
            <section className="om-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <h2 style={cardTitle}>基于执行事实的重排结果</h2>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Pill
                    text={replanResult.solution_valid ? '独立验证通过' : replanResult.manual_decision_required ? '需人工决策' : '未通过'}
                    tone={replanResult.solution_valid ? 'ok' : 'warn'}
                    dot
                  />
                  <Pill text={`${replanResult.total_time_seconds.toFixed(2)}s`} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                <Pill text={`状态 ${replanResult.status}`} tone={replanResult.solution_valid ? 'ok' : 'warn'} />
                <Pill text={`Makespan ${replanResult.makespan_slots ?? '—'} 槽`} />
                <Pill text={`输入调整 ${replanResult.instance_changes_count} 项`} />
              </div>
              {replanResult.messages.map((message, index) => (
                <p key={index} style={{ margin: '4px 0', fontSize: '0.82rem', color: 'var(--text-2)' }}>{message}</p>
              ))}
              <div style={{ overflowX: 'auto', marginTop: 12 }}>
                <table className="om-table">
                  <thead>
                    <tr>
                      <th>任务</th>
                      <th>原计划</th>
                      <th>重排后</th>
                      <th>变化</th>
                    </tr>
                  </thead>
                  <tbody>
                    {replanResult.final_vs_original.map((change) => {
                      const moved =
                        change.final === null ||
                        change.final.machine_id !== change.original.machine_id ||
                        change.final.start_slot !== change.original.start_slot
                      return (
                        <tr key={change.task_id}>
                          <td style={{ fontWeight: 600 }}>{change.task_id}</td>
                          <td>{change.original.machine_id} · {change.original.start_slot}–{change.original.end_slot}</td>
                          <td>{change.final ? `${change.final.machine_id} · ${change.final.start_slot}–${change.final.end_slot}` : '已取消'}</td>
                          <td>{moved ? <Pill text="已调整" tone="warn" /> : <Pill text="保持" tone="ok" />}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        {/* ---- 侧栏：版本审批 / 待决策 / 时间线 / 证据 ---- */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* ---- 计划版本与审批 ---- */}
          <section className="om-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <h2 style={cardTitle}>计划版本与审批</h2>
              {workflow && <Pill text={`当前 V${workflow.current_version ?? '—'}`} tone="ok" dot />}
            </div>
            {!workflow && (
              <button className="om-btn om-btn-primary" style={{ width: '100%' }} onClick={() => workflowAction('start')} disabled={busy !== null}>
                {busy === 'replan' ? <Spinner /> : <Icon name="branch" size={15} />}
                登记初始计划
              </button>
            )}
            {workflow && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {workflow.versions.map((v) => (
                  <div key={v.version} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: '0.82rem' }}>
                    <strong style={{ minWidth: 34 }}>V{v.version}</strong>
                    <Pill
                      text={
                        { APPROVED: '已批准', CANDIDATE: '待审批', REJECTED: '已拒绝', SUPERSEDED: '已被取代' }[v.status] ??
                        v.status
                      }
                      tone={v.status === 'APPROVED' ? 'ok' : v.status === 'CANDIDATE' ? 'warn' : v.status === 'REJECTED' ? 'danger' : 'muted'}
                    />
                    <span style={{ color: 'var(--text-2)' }}>
                      {v.label.split('·')[1]?.trim() || v.label} · {v.makespan_slots ?? '—'} 槽
                    </span>
                    {v.status === 'CANDIDATE' && (
                      <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
                        <button className="om-btn om-btn-primary" style={{ padding: '3px 12px', fontSize: 12 }} onClick={() => workflowAction('approve', v.version)} disabled={busy !== null || !v.solution_valid}>
                          批准
                        </button>
                        <button className="om-btn om-btn-danger" style={{ padding: '3px 12px', fontSize: 12 }} onClick={() => workflowAction('reject', v.version)} disabled={busy !== null}>
                          否决
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                <button className="om-btn" style={{ marginTop: 4 }} onClick={() => workflowAction('propose')} disabled={busy !== null}>
                  {busy === 'replan' ? <Spinner /> : <Icon name="refresh" size={15} />}
                  基于执行事实提出重排候选
                </button>
              </div>
            )}
          </section>

          {pending && (
            <section className="om-clarify-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <Icon name="alert" size={17} />
                <strong style={{ fontSize: '0.95rem' }}>待确认决策</strong>
              </div>
              <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: 'var(--text-2)', lineHeight: 1.6 }}>{pending.message}</p>
              {pending.outages?.map((outage) => (
                <div key={outage.machine_id} style={{ fontSize: '0.82rem', marginBottom: 6 }}>
                  <Pill text={`${outage.machine_id} 自槽 ${outage.start_slot} 故障`} tone="danger" />
                  {outage.expected_recovery_slot !== null && (
                    <span style={{ marginLeft: 8, color: 'var(--text-3)' }}>预计恢复于槽 {outage.expected_recovery_slot}（预报，非事实）</span>
                  )}
                </div>
              ))}
              {pending.reason === 'active_outage' && (
                <button className="om-btn om-btn-primary" style={{ marginTop: 8, width: '100%' }} onClick={runReplan} disabled={busy !== null}>
                  {busy === 'replan' ? <Spinner /> : <Icon name="refresh" size={15} />}
                  基于执行事实重排（待确认）
                </button>
              )}
            </section>
          )}

          <section className="om-card">
            <h2 style={cardTitle}>事件时间线</h2>
            {!execution?.events.length && (
              <div style={{ fontSize: '0.85rem', color: 'var(--text-2)' }}>尚无事件。从上方记录第一条执行事实。</div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {execution?.events.map((event) => (
                <div key={event.event_id} style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: '0.82rem' }}>
                  <span className="om-icon-chip" style={{ width: 26, height: 26, borderRadius: 8 }}>
                    <Icon name={EVENT_TYPES.find((t) => t.key === event.event_type)?.icon ?? 'activity'} size={13} />
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ color: 'var(--text)' }}>
                      {eventLabel(event.event_type)}
                      {event.task_id ? ` · ${event.task_id}` : ''}
                      {event.machine_id ? ` · ${event.machine_id}` : ''}
                    </div>
                    <div style={{ color: 'var(--text-3)', fontSize: 11.5 }}>槽 {event.event_slot} · {event.source}</div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="om-card">
            <h2 style={cardTitle}>执行证据</h2>
            {execution ? (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                  <Pill text={`格式 ${execution.evidence.format}`} />
                  <Pill text={`链尾 ${execution.evidence.chain_tail.slice(0, 16)}…`} tone="muted" />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button className="om-btn" onClick={exportEvidence}>
                    <Icon name="download" size={15} /> 导出证据日志 JSON
                  </button>
                  <button className="om-btn om-btn-danger" onClick={async () => onSnapshot(await api.executionClear())}>
                    <Icon name="undo" size={15} /> 清空执行日志
                  </button>
                </div>
              </>
            ) : (
              <div style={{ fontSize: '0.85rem', color: 'var(--text-2)' }}>尚无事件可导出。</div>
            )}
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 10 }}>
              哈希链可检测意外改动，不构成签名或防抵赖证明；导出后可离线复核。
            </div>
          </section>

          {error && (
            <Note tone="danger">
              <Icon name="alert" size={18} />
              <span>{error}</span>
            </Note>
          )}
        </div>
      </div>
    </>
  )
}

const cardTitle = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  fontFamily: 'var(--font-display)',
  fontSize: '0.95rem',
  fontWeight: 600,
  margin: '0 0 12px',
} as const

const codeStyle = {
  fontFamily: 'Space Grotesk, monospace',
  fontSize: '0.75rem',
  background: 'rgba(148,163,184,0.1)',
  padding: '2px 7px',
  borderRadius: 6,
} as const
