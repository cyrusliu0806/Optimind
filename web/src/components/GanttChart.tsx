import { useMemo, useState } from 'react'

import type { Instance, ScheduleEntry } from '../lib/api'

// R10.1：甘特图 v3 —— 专项修复版。
// 修复清单（对应验收撤销的问题）：
// 1. 时间轴独立两级表头（日期行 14px + 时间行 13px，总高 ~66px），
//    不与设备行共用高度，刻度绝不被任务行遮挡；
// 2. 删除 minWidth 上限：绘图区像素宽 = 每小时像素 × 可见小时数，
//    文字永不随容器缩小；
// 3. 设备名称列 position:sticky 真冻结，横向滚动始终可见；
// 4. 自然时间刻度（30 分钟/1/2/4/6/12 小时），纵向网格线与刻度严格对齐；
// 5. 缩放 12h / 24h / 48h / 全部；
// 6. 任务按实验流程分组配色（W1/W2…），条上显示「W1 · 检测」式简称，
//    窄条只留短标识，完整详情走悬停/键盘；
// 7. 任务条宽度严格等于实际持续时间（无最小宽度失真）；
// 8. 故障区间 + 设备可用窗口图层（仅真实数据）；
// 9. horizon 恰为主刻度整数倍时不重复渲染末刻度。
// 时间槽的数学语义不变；显示时间由统一映射函数产生，各页共享同一 timeOrigin。

export interface FaultWindow {
  machine_id: string
  start_slot: number
  end_slot: number | null
  confirmed?: boolean
}

export interface AvailabilityWindow {
  machine_id: string
  start_slot: number
  end_slot: number
}

export interface TimeOrigin {
  date: string // YYYY-MM-DD
  time: string // HH:MM
}

const GROUP_COLORS = ['#497AA5', '#4C9585', '#8A7FA3', '#A38F7F', '#7FA8B8', '#9B7FA3']
const TYPE_ZH: Record<string, string> = {
  prep: '制备',
  test: '检测',
  analysis: '分析',
  reaction: '反应',
}

function flowGroup(taskName: string, taskType: string): { id: string; label: string } {
  const match = taskName.match(/(w\d+)/i)
  if (match) {
    const id = match[1].toUpperCase()
    return { id, label: `${id} · ${TYPE_ZH[taskType] ?? taskType}` }
  }
  return { id: taskName, label: taskName }
}

export function GanttChart({
  instance,
  schedule,
  faultWindows = [],
  availabilityWindows = [],
  timeOrigin,
  compact = false,
  executedStatus,
}: {
  instance: Instance
  schedule: ScheduleEntry[]
  faultWindows?: FaultWindow[]
  availabilityWindows?: AvailabilityWindow[]
  timeOrigin?: TimeOrigin
  /** 真实执行状态（来自回放事实）：task_id → PENDING/RUNNING/COMPLETED/... */
  executedStatus?: Record<string, string>
  /** 紧凑模式（首页）：固定 12/24/48 视图可用，初始取全部计划。 */
  compact?: boolean
}) {
  const totalHours = Math.max(1, (instance.horizon_slots * instance.slot_minutes) / 60)
  const zoomOptions = useMemo(() => {
    const base = [12, 24, 48].filter((hours) => hours < totalHours)
    return [...base, Math.ceil(totalHours)]
  }, [totalHours])
  const [zoomIndex, setZoomIndex] = useState(() => {
    const all = zoomOptions.length - 1
    return compact ? Math.min(1, all) : all
  })
  const hoursShown = Math.min(zoomOptions[zoomIndex], totalHours)
  // 每小时像素宽：小视图更宽（文字恒定，绘图区按比例加宽）。
  const pxPerHour = hoursShown <= 12 ? 90 : hoursShown <= 24 ? 52 : hoursShown <= 48 ? 30 : Math.max(12, Math.round((hoursShown * 40) / totalHours))
  const windowSlots = Math.min(instance.horizon_slots, Math.ceil((hoursShown * 60) / instance.slot_minutes))
  const plotWidth = Math.round(pxPerHour * hoursShown)
  const labelWidth = compact ? 150 : 210

  const [hover, setHover] = useState<ScheduleEntry | null>(null)
  const [selected, setSelected] = useState<ScheduleEntry | null>(null)
  const [fullscreen, setFullscreen] = useState(false)

  const tasks = useMemo(
    () => Object.fromEntries(instance.tasks.map((task) => [task.task_id, task])),
    [instance],
  )
  // 实验流程分组配色：同组任务跨设备同色。
  const groupColor = useMemo(() => {
    const map: Record<string, string> = {}
    let index = 0
    for (const task of instance.tasks) {
      const group = flowGroup(task.name, task.task_type).id
      if (!(group in map)) {
        map[group] = GROUP_COLORS[index % GROUP_COLORS.length]
        index += 1
      }
    }
    return map
  }, [instance])

  // 刻度：自然时间间隔（分钟），取像素间距 ≥ 88px 的最小档。
  const tickMinutes = useMemo(() => {
    const candidates = [30, 60, 120, 240, 360, 720, 1440]
    for (const candidate of candidates) {
      if ((candidate / 60) * pxPerHour >= 88) return candidate
    }
    return 1440
  }, [pxPerHour])
  const ticks = useMemo(() => {
    const list: number[] = []
    for (let minute = 0; minute < hoursShown * 60; minute += tickMinutes) {
      list.push(minute)
    }
    return list
  }, [hoursShown, tickMinutes])

  const origin = new Date(`${timeOrigin?.date ?? '2026-01-01'}T${timeOrigin?.time ?? '00:00'}:00`)
  function tickLabelDate(minute: number): string {
    const at = new Date(origin.getTime() + minute * 60000)
    return `${at.getMonth() + 1}月${at.getDate()}日`
  }
  function tickLabelTime(minute: number): string {
    const at = new Date(origin.getTime() + minute * 60000)
    return `${`${at.getHours()}`.padStart(2, '0')}:${`${at.getMinutes()}`.padStart(2, '0')}`
  }
  function slotLabel(slot: number): string {
    const at = new Date(origin.getTime() + slot * instance.slot_minutes * 60000)
    return `${`${at.getHours()}`.padStart(2, '0')}:${`${at.getMinutes()}`.padStart(2, '0')}`
  }

  function inWindow(start: number, end: number): boolean {
    return end > 0 && start < windowSlots
  }
  const barInfo = useMemo(() => {
    const map: Record<string, { color: string; short: string; full: string }> = {}
    for (const task of instance.tasks) {
      const group = flowGroup(task.name, task.task_type)
      map[task.task_id] = { color: groupColor[group.id] ?? GROUP_COLORS[0], short: group.id, full: group.label }
    }
    return map
  }, [instance, groupColor])
  function clippedLeft(start: number): number {
    return Math.max(0, xOf(start))
  }
  function clippedWidth(start: number, end: number): number {
    const left = Math.max(0, xOf(start))
    const right = Math.min(plotWidth, xOf(Math.min(end, windowSlots)))
    return Math.max(0, right - left)
  }
  function xOf(slot: number): number {
    return (slot * instance.slot_minutes * pxPerHour) / 60
  }

  const gridlines = (
    <>
      {ticks.map((minute) => (
        <div
          key={`grid-${minute}`}
          className="g3-gridline"
          style={{ left: (minute / 60) * pxPerHour }}
        />
      ))}
    </>
  )

  return (
    <div className={`g3 ${fullscreen ? 'g3-fullscreen' : ''}`}>
      <div className="g3-toolbar">
        <div className="g3-zoom">
          <button
            className="om-choice g3-fullscreen-toggle"
            style={{ width: 'auto' }}
            onClick={() => setFullscreen((prev) => !prev)}
          >
            {fullscreen ? '退出全屏' : '全屏查看'}
          </button>
          {zoomOptions.map((hours, index) => (
            <button
              key={hours}
              className={`om-choice ${index === zoomIndex ? 'selected' : ''}`}
              style={{ width: 'auto', padding: '3px 12px', fontSize: 12.5 }}
              onClick={() => setZoomIndex(index)}
            >
              {index === zoomOptions.length - 1 && hours >= totalHours ? '全部计划' : `${hours} 小时`}
            </button>
          ))}
        </div>
        <span className="g3-hint">
          每槽 {instance.slot_minutes} 分钟 · 显示 {hoursShown} 小时 · 悬停任务查看完整详情
        </span>
      </div>

      <div className="g3-scroll">
        <div
          className="g3-canvas"
          style={{ width: labelWidth + plotWidth, ['--gantt-label-width' as string]: `${labelWidth}px` }}
        >
          {/* 两级时间轴表头（独立组件与样式，不与设备行共用高度） */}
          <div className="g3-header">
            <div className="g3-sticky g3-header-corner">科研设备</div>
            <div className="g3-header-plot" style={{ width: plotWidth }}>
              <div className="g3-header-date" style={{ width: plotWidth }}>
                {(() => {
                  // P0-1a：日期分组按自然日 00:00 计算——找出可见窗口内每个
                  // 午夜对应的分钟位置（origin 当日 00:00 与后续每日 00:00），
                  // 不吸附主刻度。
                  const originMidnight = new Date(`${timeOrigin?.date ?? '2026-01-01'}T00:00:00`)
                  // P0-0d：首段日期标题 = 时间原点对应日期（minute 0），不得丢失；
                  // 后续分界线严格为每个自然日 00:00。
                  const labels: { minute: number; text: string }[] = [
                    { minute: 0, text: tickLabelDate(0) },
                  ]
                  let minute = -((origin.getTime() - originMidnight.getTime()) / 60000)
                  while (minute < hoursShown * 60) {
                    if (minute > 0) labels.push({ minute, text: tickLabelDate(minute) })
                    minute += 1440
                  }
                  return labels.map(({ minute, text }, index) => (
                    <div
                      key={`d-${minute}`}
                      className={`g3-date-label ${index === labels.length - 1 && (minute / 60) * pxPerHour > plotWidth - 60 ? 'g3-date-label-last' : ''}`}
                      style={{ left: Math.min((minute / 60) * pxPerHour, plotWidth - 56) }}
                    >
                      {text}
                    </div>
                  ))
                })()}
              </div>
              <div className="g3-header-time" style={{ width: plotWidth }}>
                {ticks.map((minute, index) => (
                  <span
                    key={`t-${minute}`}
                    className={`g3-time-label ${index === ticks.length - 1 ? 'g3-time-label-last' : ''}`}
                    style={{ left: Math.min((minute / 60) * pxPerHour, plotWidth) }}
                  >
                    {tickLabelTime(minute)}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* 设备行 */}
          {instance.machines.map((machine) => {
            const rows = schedule.filter((entry) => entry.machine_id === machine.machine_id)
            const faults = faultWindows.filter((fault) => fault.machine_id === machine.machine_id)
            const availability = availabilityWindows.filter(
              (window) => window.machine_id === machine.machine_id,
            )
            return (
              <div className="g3-row" key={machine.machine_id}>
                <div className="g3-sticky g3-label">
                  <div className="g3-machine">{machine.name}</div>
                  <div className="g3-machine-id">{machine.machine_id}</div>
                </div>
                <div className="g3-plot" style={{ width: plotWidth }}>
                  {gridlines}
                  {availability.map((window, index) => {
                    if (!inWindow(window.start_slot, window.end_slot)) return null
                    return (
                      <div
                        key={`av-${index}`}
                        className="g3-availability"
                        style={{
                          left: clippedLeft(window.start_slot),
                          width: clippedWidth(window.start_slot, window.end_slot),
                        }}
                        title={`设备可用时段：槽 ${window.start_slot}–${window.end_slot}`}
                      />
                    )
                  })}
                  {faults.map((fault, index) => {
                    if (!inWindow(fault.start_slot, fault.end_slot ?? fault.start_slot + 1)) return null
                    return (
                      <div
                        key={`fault-${index}`}
                        className={`g3-fault ${fault.confirmed ? 'confirmed' : ''}`}
                        style={{
                          left: clippedLeft(fault.start_slot),
                          width: clippedWidth(
                            fault.start_slot,
                            fault.end_slot ?? windowSlots,
                          ),
                        }}
                        title={`故障停机：槽 ${fault.start_slot}–${fault.end_slot ?? '未确认'}${
                          fault.confirmed ? '（实际恢复已确认）' : '（恢复预报，未确认）'
                        }`}
                      >
                        故障停机
                      </div>
                    )
                  })}
                  {rows.map((entry) => {
                    if (!inWindow(entry.start_slot, entry.end_slot)) return null
                    const info = barInfo[entry.task_id] ?? {
                      color: GROUP_COLORS[0],
                      short: entry.task_id,
                      full: entry.task_id,
                    }
                    const width = clippedWidth(entry.start_slot, entry.end_slot)
                    const showFull = width >= 78
                    // P0-1e：计划与故障窗重叠 → 明确标记受故障影响（禁止表现为正常可执行）。
                    const faultHit = faults.find((fault) => {
                      const faultEnd = fault.end_slot ?? windowSlots
                      return entry.start_slot < faultEnd && entry.end_slot > fault.start_slot
                    })
                    return (
                      <div
                        key={entry.task_id}
                        className={`g3-bar ${faultHit ? 'g3-bar-affected' : ''}`}
                        style={{
                          left: clippedLeft(entry.start_slot),
                          width,
                          background: info.color,
                        }}
                        onMouseEnter={() => setHover(entry)}
                        onMouseLeave={() => setHover(null)}
                        onFocus={() => setHover(entry)}
                        onClick={() => setSelected(entry)}
                        tabIndex={0}
                        title={`${info.full}（${entry.task_id}）· 槽 ${entry.start_slot}–${entry.end_slot} · ${machine.name}${faultHit ? ' · ⚠ 与故障窗口重叠，待修复' : ''}`}
                      >
                        <span>{showFull ? info.full : info.short}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="g3-footer">
        {selected ? (
          <span>
            <strong>{tasks[selected.task_id]?.name ?? selected.task_id}</strong>（{selected.task_id}）· 设备{' '}
            {instance.machines.find((machine) => machine.machine_id === selected.machine_id)?.name ?? selected.machine_id}
            （{selected.machine_id}）· 计划 {selected.start_slot}–{selected.end_slot} 槽 · 工期{' '}
            {selected.end_slot - selected.start_slot} 槽
            {timeOrigin ? ` · ${slotLabel(selected.start_slot)} → ${slotLabel(selected.end_slot)}` : ''}
            {executedStatus?.[selected.task_id] ? ` · 真实状态：${executedStatus[selected.task_id]}` : ' · 真实状态：未开始（计划）'}
            {'　'}
            <button
              className="om-choice"
              style={{ width: 'auto', padding: '1px 8px', fontSize: 11.5, display: 'inline-flex' }}
              onClick={() => setSelected(null)}
            >
              关闭
            </button>
          </span>
        ) : hover ? (
          <span>
            <strong>{tasks[hover.task_id]?.name ?? hover.task_id}</strong>（{hover.task_id}）· 槽{' '}
            {hover.start_slot}–{hover.end_slot}
            {timeOrigin
              ? ` · ${slotLabel(hover.start_slot)} → ${slotLabel(hover.end_slot)}`
              : ''}{' '}
            · 工期 {hover.end_slot - hover.start_slot} 槽 ·{' '}
            {instance.machines.find((machine) => machine.machine_id === hover.machine_id)?.name ?? hover.machine_id}
          </span>
        ) : (
          <span className="g3-legend">
            <i className="g3-legend-bar" /> 实验任务（同流程同色）
            {faultWindows.length > 0 && (
              <>
                <i className="g3-legend-fault" /> 故障停机（斜纹 = 恢复未确认）
              </>
            )}
            {availabilityWindows.length > 0 && (
              <>
                <i className="g3-legend-availability" /> 设备可用时段
              </>
            )}
          </span>
        )}
      </div>
    </div>
  )
}
