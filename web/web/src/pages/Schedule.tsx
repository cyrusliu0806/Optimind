import { useState } from 'react'

import type { Instance, ScheduleEntry, Snapshot } from '../lib/api'
import { api, solveView } from '../lib/api'
import { Icon } from '../lib/icons'
import { GanttChart } from '../components/GanttChart'
import { MetricCard, Note, PageHeader, Pill, Spinner } from '../components/ui'

export function SchedulePage({
  snapshot,
  onSnapshot,
  timeOrigin,
  onTimeOrigin,
}: {
  snapshot: Snapshot
  onSnapshot: (next: Snapshot) => void
  timeOrigin: { date: string; time: string }
  onTimeOrigin: (next: { date: string; time: string }) => void
}) {
  const [limit, setLimit] = useState(30)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { instance } = snapshot
  const solve = snapshot.results.effective ?? snapshot.results.solve
  const fromApproved = snapshot.results.effective?.source === 'approved_version'
  const hasFreshSolve = snapshot.results.solve != null
  const view = solveView(solve)

  async function run() {
    setBusy(true)
    setError(null)
    try {
      onSnapshot(await api.solve(limit))
    } catch (err) {
      setError(String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  function download(filename: string, content: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
    URL.revokeObjectURL(url)
  }

  // ---- R3 P0-4A / R9：真实日期时间展示（本地映射；不接入校方预约平台数据）。
  // 实验起始时间只影响显示，不改变时间槽的数学语义。
  const startDate = timeOrigin.date
  const startTime = timeOrigin.time
  function slotLabel(slot: number): string {
    const minutes = slot * instance.slot_minutes
    const at = new Date(`${startDate}T${startTime}:00`)
    at.setMinutes(at.getMinutes() + minutes)
    const mm = `${at.getMonth() + 1}`.padStart(2, '0')
    const dd = `${at.getDate()}`.padStart(2, '0')
    const hh = `${at.getHours()}`.padStart(2, '0')
    const mi = `${at.getMinutes()}`.padStart(2, '0')
    return `${mm}-${dd} ${hh}:${mi}`
  }

  return (
    <>
      <PageHeader
        kicker="Verified CP-SAT schedule"
        title="智能排程"
        subtitle="使用 CP-SAT 最小化最后一项任务的完成时间，并独立复核全部硬约束。"
        chips={
          <>
            <Pill text={`每槽 ${instance.slot_minutes} 分钟 · 不支持中断`} />
            <Pill text={`日期映射：本地录入（未接入校方预约平台）`} tone="muted" />
            {solve && <Pill text={view.headline} tone={view.tone} dot={view.tone !== 'muted'} />}
          </>
        }
      />

      <div className="om-card" style={{ display: 'flex', gap: 14, alignItems: 'flex-end', marginBottom: 22 }}>
        <div style={{ width: 170 }}>
          <label className="om-label" htmlFor="start-date">
            实验起始日期
          </label>
          <input
            id="start-date"
            className="om-input"
            type="date"
            value={startDate}
            onChange={(event) => onTimeOrigin({ date: event.target.value, time: startTime })}
          />
        </div>
        <div style={{ width: 130 }}>
          <label className="om-label" htmlFor="start-time">
            起始时间
          </label>
          <input
            id="start-time"
            className="om-input"
            type="time"
            value={startTime}
            onChange={(event) => onTimeOrigin({ date: startDate, time: event.target.value })}
          />
        </div>
        <div style={{ width: 200 }}>
          <label className="om-label" htmlFor="time-limit">
            求解时间上限（秒）
          </label>
          <input
            id="time-limit"
            className="om-input"
            type="number"
            min={0}
            max={3600}
            step={1}
            value={limit}
            onChange={(event) => setLimit(Number(event.target.value))}
          />
        </div>
        <button className="om-btn om-btn-primary" style={{ height: 42 }} onClick={run} disabled={busy}>
          {busy ? <Spinner /> : <Icon name="cpu" size={16} />}
          {busy ? '正在构建模型并求解…' : '生成排程'}
        </button>
        <span style={{ fontSize: 12.5, color: 'var(--text-3)', paddingBottom: 10 }}>
          设置为 0 可验证 UNKNOWN 状态处理。
        </span>
      </div>

      {error && (
        <Note tone="danger">
          <Icon name="alert" size={18} />
          <span>{error}</span>
        </Note>
      )}

      {!solve && !error && (
        <Note>
          <Icon name="gantt" size={18} />
          <span>尚未运行。请确认数据后生成排程。</span>
        </Note>
      )}

      {solve && (
        <>
          <Note
            tone={
              view.tone === 'ok' ? 'ok' : view.tone === 'warn' ? 'warn' : view.tone === 'danger' ? 'danger' : 'muted'
            }
          >
            <Icon name={view.tone === 'ok' ? 'check' : 'alert'} size={18} />
            <span>
              <strong>{view.headline}</strong>
              <br />
              {solve.status === 'UNKNOWN'
                ? '当前没有足够信息判断是否存在可行方案；可增加时间预算后重试。'
                : solve.status === 'INFEASIBLE'
                  ? '当前约束组合不可行；请查看「冲突诊断与方案比较」。'
                  : '独立验证通过：所有必做任务、设备、时间窗口、依赖和 Makespan 均已复核。'}
              {solve.diagnostic ? ` ${solve.diagnostic}` : ''}
            </span>
          </Note>

          {fromApproved && (
            <Note>
              <Icon name="clock" size={18} />
              <span>
                当前展示的是已批准计划
                {snapshot.results.effective?.version != null
                  ? `（版本 V${snapshot.results.effective.version}）`
                  : ''}
                的存储结果：求解时间标注「历史结果」表示直接读取既有计划，未重新运行求解器。
                {hasFreshSolve ? '检测到更新的求解结果——未经人工审批，它不会成为当前计划。' : ''}
              </span>
            </Note>
          )}

          {solve.schedule.length > 0 && (
            <>
              <div className="grid grid-cols-4 gap-4" style={{ marginTop: 22 }}>
                <MetricCard
                  icon="check"
                  label="状态"
                  value={<Pill text={view.headline} tone={view.tone} dot />}
                  delay={0}
                />
                <MetricCard icon="clock" label="Makespan（槽）" value={solve.makespan_slots ?? '—'} delay={40} />
                <MetricCard
                  icon="cpu"
                  label="求解时间"
                  value={
                    solve.wall_time_seconds > 0
                      ? `${Math.round(solve.wall_time_seconds * 1000) / 1000} 秒`
                      : fromApproved
                        ? '历史结果'
                        : '0 秒'
                  }
                  note={fromApproved && solve.wall_time_seconds <= 0 ? '读取已批准版本，未重新求解' : undefined}
                  delay={80}
                />
                <MetricCard icon="activity" label="最优界限" value={solve.best_bound ?? '—'} delay={120} />
              </div>

              <h2 style={sectionTitle}>排程甘特图</h2>
              <GanttChart
                instance={instance}
                schedule={solve.schedule}
                faultWindows={(snapshot.execution?.replay?.machines ?? [])
                  .filter((machine) => machine.status === 'DOWN')
                  .map((machine) => ({
                    machine_id: machine.machine_id,
                    start_slot: machine.outages[machine.outages.length - 1]?.start_slot ?? 0,
                    end_slot: machine.outages[machine.outages.length - 1]?.end_slot ?? null,
                    confirmed: false,
                  }))}
                availabilityWindows={instance.machines.flatMap((machine) =>
                  machine.available_windows.map((window) => ({
                    machine_id: machine.machine_id,
                    start_slot: window.start_slot,
                    end_slot: window.end_slot,
                  })),
                )}
                executedStatus={Object.fromEntries(
                  (snapshot.execution?.replay?.tasks ?? []).map((task) => [task.task_id, task.status]),
                )}
                timeOrigin={{ date: startDate, time: startTime }}
              />

              <h2 style={{ ...sectionTitle, marginTop: 26 }}>任务明细</h2>
              <div className="om-card" style={{ padding: 0, overflow: 'auto' }}>
                <table className="om-table">
                  <thead>
                    <tr>
                      <th>任务</th>
                      <th>设备</th>
                      <th style={{ textAlign: 'right' }}>开始槽</th>
                      <th>开始时间</th>
                      <th style={{ textAlign: 'right' }}>结束槽</th>
                      <th>结束时间</th>
                      <th style={{ textAlign: 'right' }}>工期（槽）</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...solve.schedule]
                      .sort((a, b) => a.start_slot - b.start_slot)
                      .map((row) => (
                        <tr key={row.task_id}>
                          <td style={{ fontWeight: 600 }}>{row.task_id}</td>
                          <td>{row.machine_id}</td>
                          <td style={{ textAlign: 'right' }}>{row.start_slot}</td>
                          <td style={{ fontSize: '0.78rem', color: 'var(--text-2)' }}>{slotLabel(row.start_slot)}</td>
                          <td style={{ textAlign: 'right' }}>{row.end_slot}</td>
                          <td style={{ fontSize: '0.78rem', color: 'var(--text-2)' }}>{slotLabel(row.end_slot)}</td>
                          <td style={{ textAlign: 'right' }}>{row.end_slot - row.start_slot}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>

              <div style={{ display: 'flex', gap: 12, marginTop: 20 }}>
                <button
                  className="om-btn"
                  onClick={() =>
                    download('optimind_schedule.csv', scheduleCsv(instance, solve.schedule), 'text/csv')
                  }
                >
                  <Icon name="download" size={15} /> 下载排程 CSV
                </button>
                <button
                  className="om-btn"
                  onClick={() =>
                    download(
                      'optimind_schedule_result.json',
                      JSON.stringify(solve, null, 2),
                      'application/json',
                    )
                  }
                >
                  <Icon name="download" size={15} /> 下载完整结果 JSON
                </button>
              </div>
            </>
          )}
        </>
      )}
    </>
  )
}

function scheduleCsv(instance: Instance, schedule: ScheduleEntry[]) {
  const header = 'task_id,machine_id,start_slot,end_slot,duration_slots'
  const rows = schedule.map(
    (row) => `${row.task_id},${row.machine_id},${row.start_slot},${row.end_slot},${row.end_slot - row.start_slot}`,
  )
  return [header, ...rows, `# instance=${instance.instance_id}; slot_minutes=${instance.slot_minutes}`].join('\n')
}

const sectionTitle = {
  fontFamily: 'var(--font-display)',
  fontSize: '1.15rem',
  fontWeight: 600,
  margin: '26px 0 14px',
} as const
