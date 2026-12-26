import { useState } from 'react'

import type { Snapshot } from '../lib/api'
import { api, solveView } from '../lib/api'
import { Icon } from '../lib/icons'
import { GanttChart } from '../components/GanttChart'
import { MetricCard, Note, PageHeader, Pill, Spinner } from '../components/ui'

export function ReplanPage({ snapshot, onSnapshot }: { snapshot: Snapshot; onSnapshot: (next: Snapshot) => void }) {
  const [currentSlot, setCurrentSlot] = useState(2)
  const [machineId, setMachineId] = useState(snapshot.instance.machines[0]?.machine_id ?? '')
  const [failureStart, setFailureStart] = useState(2)
  const [failureEnd, setFailureEnd] = useState(4)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const original = snapshot.results.effective ?? snapshot.results.solve
  const replan = snapshot.results.replan

  async function run() {
    setBusy(true)
    setError(null)
    try {
      onSnapshot(
        await api.replan({
          current_slot: currentSlot,
          failed_machine_id: machineId,
          failure_start_slot: failureStart,
          failure_end_slot: failureEnd,
          max_time_seconds: 10,
        }),
      )
    } catch (err) {
      setError(String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        kicker="Deterministic disruption recovery"
        title="设备故障重排"
        subtitle="两阶段重排：先恢复可行，再最小化干扰；每个候选都经过独立验证。"
        chips={<Pill text={original?.schedule.length ? '已加载原计划' : '需要先在「智能排程」生成原计划'} tone={original?.schedule.length ? 'ok' : 'warn'} />}
      />

      <div className="om-card" style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 22 }}>
        <div style={{ width: 150 }}>
          <label className="om-label" htmlFor="current-slot">当前时间槽</label>
          <input id="current-slot" className="om-input" type="number" min={0} value={currentSlot}
            onChange={(event) => setCurrentSlot(Number(event.target.value))} />
        </div>
        <div style={{ width: 190 }}>
          <label className="om-label" htmlFor="failed-machine">故障设备</label>
          <select id="failed-machine" className="om-select" value={machineId}
            onChange={(event) => setMachineId(event.target.value)}>
            {snapshot.instance.machines.map((machine) => (
              <option key={machine.machine_id} value={machine.machine_id}>
                {machine.name}（{machine.machine_id}）
              </option>
            ))}
          </select>
        </div>
        <div style={{ width: 130 }}>
          <label className="om-label" htmlFor="failure-start">故障开始槽</label>
          <input id="failure-start" className="om-input" type="number" min={0} value={failureStart}
            onChange={(event) => setFailureStart(Number(event.target.value))} />
        </div>
        <div style={{ width: 130 }}>
          <label className="om-label" htmlFor="failure-end">故障结束槽</label>
          <input id="failure-end" className="om-input" type="number" min={0} value={failureEnd}
            onChange={(event) => setFailureEnd(Number(event.target.value))} />
        </div>
        <button className="om-btn om-btn-primary" style={{ height: 42 }} onClick={run} disabled={busy || !original?.schedule.length}>
          {busy ? <Spinner /> : <Icon name="wrench" size={16} />}
          执行重排
        </button>
      </div>

      {error && (
        <Note tone="danger">
          <Icon name="alert" size={18} />
          <span>{error}</span>
        </Note>
      )}

      {!replan && !error && (
        <Note>
          <Icon name="wrench" size={18} />
          <span>
            {original?.schedule.length
              ? '设置故障情景后执行重排；未开始的尚未执行任务会被重新安排，已完成和运行中任务保持不动。'
              : '重排基于已验证的原计划；请先到「智能排程」生成排程。'}
          </span>
        </Note>
      )}

      {replan && (
        <>
          <Note tone={replan.status === 'CONFLICT' ? 'warn' : solveView(replan).tone === 'ok' ? 'ok' : 'warn'}>
            <Icon name={replan.status === 'CONFLICT' ? 'alert' : 'check'} size={18} />
            <span>
              <strong>{replan.status === 'CONFLICT' ? '需要人工决策' : solveView(replan).headline}</strong>
              <br />
              {replan.status === 'CONFLICT'
                ? '在保持原 Makespan 上限的前提下无可行重排；可选择放宽 Makespan 上限或人工调整后重试。'
                : '重排结果已通过独立复验（前序、设备容量、故障窗口与执行状态）。'}
            </span>
          </Note>

          <div className="grid grid-cols-4 gap-4" style={{ marginTop: 22 }}>
            <MetricCard icon="clock" label="新 Makespan（槽）" value={replan.makespan_slots ?? '—'}
              note={replan.makespan_change !== null ? `相对原计划 ${replan.makespan_change >= 0 ? '+' : ''}${replan.makespan_change}` : undefined} />
            <MetricCard icon="refresh" label="改派任务" value={replan.machine_changes} note="更换设备的任务数" />
            <MetricCard icon="activity" label="平移总量" value={replan.total_start_shift} note={`${replan.start_changes} 项开始时间变化`} />
            <MetricCard icon="shield" label="干扰度" value={replan.disruption ?? '—'} note="alpha·改派 + beta·平移" />
          </div>

          {replan.schedule.length > 0 && (
            <>
              <h2 style={sectionTitle}>重排后甘特图</h2>
              <GanttChart instance={snapshot.instance} schedule={replan.schedule} />
            </>
          )}

          {replan.messages.length > 0 && (
            <div className="om-card" style={{ marginTop: 20 }}>
              <h2 style={sectionTitleMarginless}>求解说明</h2>
              {replan.messages.map((message, index) => (
                <p key={index} style={{ margin: '4px 0', fontSize: '0.85rem', color: 'var(--text-2)' }}>{message}</p>
              ))}
            </div>
          )}
        </>
      )}
    </>
  )
}

const sectionTitle = {
  fontFamily: 'var(--font-display)',
  fontSize: '1.15rem',
  fontWeight: 600,
  margin: '26px 0 14px',
} as const

const sectionTitleMarginless = {
  fontFamily: 'var(--font-display)',
  fontSize: '1rem',
  fontWeight: 600,
  margin: '0 0 8px',
} as const
