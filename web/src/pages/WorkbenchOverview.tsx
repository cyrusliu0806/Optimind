import { useState } from 'react'

import type { ReactNode } from 'react'

import type { AgentTurn, Snapshot } from '../lib/api'
import { api, solveView } from '../lib/api'
import { Icon } from '../lib/icons'
import { GanttChart } from '../components/GanttChart'
import { MetricCard, Note, Pill, Spinner } from '../components/ui'
import workbenchArt from '../assets/brand/11_科研工作台_简洁版.png'
import privacyArt from '../assets/brand/19_隐私保护.png'

const EXAMPLE_PROMPTS = [
  '凝胶成像仪故障，分析受影响实验并给出最小代价调整方案',
  '查看当前实验进度',
]

const EVENT_LABEL: Record<string, string> = {
  TASK_STARTED: '任务开始',
  TASK_COMPLETED: '任务完成',
  TASK_DELAYED: '任务延迟',
  TASK_CANCELLED: '任务取消',
  MACHINE_DOWN: '设备故障',
  MACHINE_RECOVERED: '设备恢复',
}

function eventTone(type: string): 'ok' | 'warn' | 'danger' | 'muted' {
  if (type === 'TASK_COMPLETED' || type === 'MACHINE_RECOVERED') return 'ok'
  if (type === 'TASK_DELAYED' || type === 'TASK_CANCELLED') return 'warn'
  if (type === 'MACHINE_DOWN') return 'danger'
  return 'muted'
}

function statusCard({ label, value, note, tone }: { label: string; value: ReactNode; note: string; tone: 'ok' | 'warn' | 'danger' | 'muted' }) {
  return (
    <div className="om-metric om-enter" style={{ minHeight: 108 }}>
      <div className="om-metric-top">
        <span className="om-metric-label" style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text)' }}>
          {label}
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <span className="om-metric-value" style={{ fontSize: '1.45rem' }}>{value}</span>
        {tone !== 'muted' && (
          <span style={{ fontSize: '0.72rem' }}>
            <Pill text={note} tone={tone} dot />
          </span>
        )}
      </div>
      {tone === 'muted' && <div className="om-metric-note">{note}</div>}
    </div>
  )
}

export function OverviewPage({
  snapshot,
  onSnapshot,
  onNavigate,
  thread,
  timeOrigin,
  onAsk,
}: {
  snapshot: Snapshot
  onSnapshot: (next: Snapshot) => void
  onNavigate: (page: string) => void
  thread: AgentTurn[]
  timeOrigin: { date: string; time: string }
  onAsk: (prompt: string) => void
}) {
  const [demoBusy, setDemoBusy] = useState(false)
  const [quickAsk, setQuickAsk] = useState('')
  const instance = snapshot.instance
  const isBlank = instance.tasks.length === 0
  const solve = snapshot.results.effective ?? snapshot.results.solve
  const view = solveView(solve)
  const workflow = snapshot.workflow
  const execution = snapshot.execution
  const synthetic = Boolean((instance.metadata as { synthetic?: boolean }).synthetic)
  const protocols = instance.protocol_dependencies ?? []

  const downMachines = (execution?.replay?.machines ?? []).filter((machine) => machine.status === 'DOWN')
  const faultCount = downMachines.length
  const machineOnline = instance.machines.length - faultCount
  const events = execution?.events ?? []
  // 任务执行状态三分：计划 / 运行中 / 已完成（回放事实，不把"计划"说成"进行中"）。
  const replayTasks = execution?.replay?.tasks ?? []
  const runningCount = replayTasks.filter((task) => task.status === 'RUNNING').length
  const completedCount = replayTasks.filter((task) => task.status === 'COMPLETED').length
  const pendingCandidates = workflow?.versions.filter((version) => version.status === 'CANDIDATE') ?? []
  const latestApprovedRepair = workflow?.versions
    .filter((version) => version.origin === 'repair' && version.status === 'APPROVED')
    .slice(-1)[0]
  const pendingDraft = snapshot.agent.pending
  const pendingRepair = snapshot.results.repair
  const deadlineTight = solve
    ? solve.schedule.filter((entry) => {
        const task = instance.tasks.find((candidate) => candidate.task_id === entry.task_id)
        return task?.deadline_slot !== null && task?.deadline_slot !== undefined && entry.end_slot === task.deadline_slot
      })
    : []

  // 贴截止任务数（零冗余）
  // ---- 五阶段工作流的真实状态 ----
  const constraintCount =
    instance.tasks.reduce((sum, task) => sum + task.predecessors.length, 0) +
    instance.tasks.filter((task) => task.deadline_slot !== null).length +
    protocols.length
  const workflowSteps = [
    { label: '任务理解', detail: `${instance.tasks.length} 项任务 · ${instance.machines.length} 台设备`, done: instance.tasks.length > 0 },
    { label: '约束提取', detail: `${constraintCount} 条硬约束 · ${protocols.length} 条规程窗口`, done: constraintCount > 0 },
    { label: '数学优化', detail: solve ? `${solve.status} · Makespan ${solve.makespan_slots ?? '—'} 槽` : '尚未求解', done: Boolean(solve?.schedule?.length) },
    {
      label: '独立验证',
      detail: solve
        ? solve.validation
          ? solve.validation.valid
            ? '全部硬约束复核通过'
            : '验证未通过'
          : solve.solution_valid
            ? '独立验证通过'
            : '验证未通过'
        : '待求解后复核',
      done: Boolean(solve && (solve.validation ? solve.validation.valid : solve.solution_valid)),
    },
    { label: '人工审批', detail: workflow?.current_version ? `当前有效计划 V${workflow.current_version}` : '尚无批准版本', done: Boolean(workflow?.current_version) },
  ]

  // ---- 智能体分析结果：只认真实修复结果 ----
  const lastAgentTurn = [...thread].reverse().find((turn) => turn.role === 'agent') as
    | Extract<AgentTurn, { role: 'agent' }>
    | undefined
  const lastRepairTurn = [...thread]
    .reverse()
    .find(
      (turn): turn is Extract<AgentTurn, { role: 'agent' }> =>
        turn.role === 'agent' && turn.kind === 'repair' && !!turn.result?.result_summary,
    )
  const analysis = lastRepairTurn?.result?.result_summary ?? (pendingRepair
    ? {
        status: pendingRepair.result.status,
        status_label: pendingRepair.result.status === 'OPTIMAL' ? '已证明最优' : pendingRepair.result.status,
        solution_valid: pendingRepair.result.solution_valid,
        validation_valid: pendingRepair.result.validation?.valid ?? null,
        repair_cost_total: pendingRepair.result.repair_cost_total,
        makespan_slots: pendingRepair.result.makespan_slots,
        changed_tasks: pendingRepair.comparison.filter((row) => row.machine_changed || row.start_changed).length,
        chosen: pendingRepair.result.chosen,
        event_note: pendingRepair.event_note ?? null,
      }
    : null)

  async function loadDemo() {
    if (demoBusy) return
    setDemoBusy(true)
    try {
      onSnapshot(await api.demo('demo_lab'))
    } finally {
      setDemoBusy(false)
    }
  }

  return (
    <>
      {/* ---- 页头（参考图：标题 + 副标题） ---- */}
      <header className="om-enter" style={{ marginBottom: 22 }}>
        <h1 className="om-title">科研工作台</h1>
        <div className="om-subtitle" style={{ maxWidth: 760 }}>
          面向实验室的可信科研执行与资源协同平台：以科研智能体驱动实验任务的理解、优化、执行与验证，提升实验效率、设备利用率与科研可追溯性。
        </div>
      </header>

      {/* ---- 科研智能体快速入口（紧凑首屏：输入即转入完整对话工作空间） ---- */}
      <section className="om-card om-enter" style={{ marginBottom: 20 }}>
        <div className="om-hero-grid">
          <img
            src={workbenchArt}
            alt=""
            style={{ width: '100%', maxWidth: 150, opacity: 0.95, justifySelf: 'center' }}
          />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.15rem', fontWeight: 700 }}>
                ✦ 科研智能体
              </h2>
              <Pill text="统一科研 AI 助理" tone="muted" />
            </div>
            <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: 'var(--text-2)' }}>
              用自然语言提出科研需求：智能体核对任务、规程与授权后给出可验证的执行方案。
            </p>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <textarea
                className="om-textarea"
                style={{ minHeight: 56, flex: 1 }}
                placeholder={
                  isBlank
                    ? '先加载示例项目或导入数据，然后在这里描述需求或异常…'
                    : '描述科研需求或异常：查询进度、报告设备故障、提出调整需求…'
                }
                value={quickAsk}
                maxLength={2000}
                onChange={(event) => setQuickAsk(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !(event.nativeEvent as KeyboardEvent).isComposing) {
                    event.preventDefault()
                    if (quickAsk.trim()) onAsk(quickAsk.trim())
                  }
                }}
              />
              <button
                className="om-btn om-btn-primary"
                style={{ height: 42, padding: '0 20px' }}
                onClick={() => quickAsk.trim() && onAsk(quickAsk.trim())}
                disabled={!quickAsk.trim()}
              >
                <Icon name="send" size={15} />
                开始分析
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
              {EXAMPLE_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  className="om-choice"
                  style={{ width: 'auto', padding: '4px 12px', fontSize: '0.78rem', color: 'var(--text-2)' }}
                  onClick={() => setQuickAsk(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ---- 最新智能体结论（摘要；完整对话在科研智能体页） ---- */}
      {lastAgentTurn && (
        <section className="om-card om-enter" style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <span className="om-icon-chip" style={{ width: 24, height: 24 }}>
                  <Icon name="brain" size={14} />
                </span>
                <strong style={{ fontSize: '0.92rem' }}>最新智能体结论</strong>
              </div>
              <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-2)', lineHeight: 1.6 }}>
                {lastAgentTurn.kind === 'repair' && lastAgentTurn.result?.result_summary
                  ? lastAgentTurn.result.note
                  : lastAgentTurn.kind === 'error'
                    ? lastAgentTurn.message
                    : (lastAgentTurn.result?.note ?? lastAgentTurn.message ?? '')}
              </p>
            </div>
            <button className="om-btn" style={{ flex: '0 0 auto' }} onClick={() => onNavigate('research')}>
              查看完整对话 ›
            </button>
          </div>
        </section>
      )}

      {/* ---- 快捷入口 ---- */}
      <div className="grid grid-cols-3 gap-4" style={{ marginBottom: 20 }}>
        <button className="om-choice" style={{ padding: '12px 16px', justifyContent: 'space-between' }} onClick={loadDemo} disabled={demoBusy}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.88rem', fontWeight: 600 }}>
            <Icon name="cpu" size={16} />
            {demoBusy ? '正在加载…' : '加载合成实验室案例'}
          </span>
          <span style={{ color: 'var(--text-3)' }}>›</span>
        </button>
        <button className="om-choice" style={{ padding: '12px 16px', justifyContent: 'space-between' }} onClick={() => onNavigate('diagnostics')}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.88rem', fontWeight: 600 }}>
            <Icon name="shield" size={16} />
            查看修复方案与冲突诊断
          </span>
          <span style={{ color: 'var(--text-3)' }}>›</span>
        </button>
        <button className="om-choice" style={{ padding: '12px 16px', justifyContent: 'space-between' }} onClick={() => onNavigate('data')}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.88rem', fontWeight: 600 }}>
            <Icon name="download" size={16} />
            导入实验数据
          </span>
          <span style={{ color: 'var(--text-3)' }}>›</span>
        </button>
      </div>

      {/* ---- 智能科研工作流（真实状态） ---- */}
      <section className="om-card" style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <span className="om-icon-chip"><Icon name="branch" size={15} /></span>
          <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1rem', fontWeight: 600 }}>
            智能科研工作流
          </h2>
          <span style={{ fontSize: 12, color: 'var(--text-3)' }}>从需求到执行的统一闭环（状态来自当前工作区）</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10 }}>
          {workflowSteps.map((step, index) => (
            <div
              key={step.label}
              style={{
                position: 'relative',
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: '10px 12px',
                background: step.done ? 'var(--accent-soft)' : 'var(--surface)',
                opacity: step.done ? 1 : 0.72,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{index + 1}</span>
                {step.done && <Icon name="check" size={13} className="text-emerald-600" />}
              </div>
              <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>{step.label}</div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-2)', marginTop: 3 }}>{step.detail}</div>
            </div>
          ))}
        </div>
      </section>

      {/* ---- 四状态卡（全部真实数据 · 明确空态） ---- */}
      <div className="grid grid-cols-4 gap-4" style={{ marginBottom: 20 }}>
        {statusCard({
          label: '实验任务',
          value: `${instance.tasks.length} 项`,
          note:
            replayTasks.length > 0
              ? `执行中 ${runningCount} · 已完成 ${completedCount} · 待执行 ${replayTasks.length - runningCount - completedCount}`
              : workflow?.current_version
                ? '已批准计划 · 尚未开始执行'
                : '计划阶段 · 尚未生成批准计划',
          tone: runningCount ? 'ok' : 'muted',
        })}
        {statusCard({
          label: '设备状态',
          value: `${machineOnline} / ${instance.machines.length} 台可用`,
          note: faultCount ? `${downMachines.map((machine) => machine.machine_id).join('、')} 故障停机` : '全部正常',
          tone: faultCount ? 'danger' : 'ok',
        })}
        {statusCard({
          label: '待确认事项',
          value: `${pendingCandidates.length + (pendingDraft ? 1 : 0)} 项`,
          note: pendingCandidates.length || pendingDraft
            ? [pendingCandidates.length && `${pendingCandidates.length} 项调度方案待审批`, pendingDraft && '1 项约束草案待确认'].filter(Boolean).join('；')
            : '没有待确认的方案或草案',
          tone: pendingCandidates.length || pendingDraft ? 'warn' : 'muted',
        })}
        {statusCard({
          label: '风险提醒',
          value: `${faultCount + deadlineTight.length} 项`,
          note: faultCount || deadlineTight.length
            ? [faultCount && `${faultCount} 台设备故障`, deadlineTight.length && `${deadlineTight.length} 项任务贴硬截止`].filter(Boolean).join('；')
            : '暂无故障或贴截止风险',
          tone: faultCount + deadlineTight.length ? 'warn' : 'muted',
        })}
      </div>

      {/* ---- 执行事件 | 最新修复候选 ---- */}
      <div className="grid grid-cols-2 gap-5" style={{ alignItems: 'start', marginBottom: 20 }}>
        <section className="om-card">
          <h2 style={cardTitle}>最近执行事件</h2>
          {!events.length && (
            <Note>
              <Icon name="alert" size={18} />
              <span>尚无执行事件。在「实验执行」页登记的任务开始/完成、设备故障/恢复会逐条进入带哈希链的证据记录。</span>
            </Note>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {events.slice(-4).reverse().map((event) => (
              <div key={event.event_id} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.84rem' }}>
                <Icon
                  name={eventTone(event.event_type) === 'danger' ? 'alert' : 'check'}
                  size={15}
                  className={eventTone(event.event_type) === 'danger' ? 'text-red-600' : 'text-emerald-600'}
                />
                <span style={{ flex: 1 }}>
                  {EVENT_LABEL[event.event_type] ?? event.event_type}
                  {event.task_id && ` · ${instance.tasks.find((task) => task.task_id === event.task_id)?.name ?? event.task_id}`}
                  {event.machine_id && ` · ${instance.machines.find((machine) => machine.machine_id === event.machine_id)?.name ?? event.machine_id}`}
                </span>
                <span style={{ color: 'var(--text-3)', fontSize: 12 }}>槽 {event.event_slot}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="om-card">
          <h2 style={cardTitle}>最新修复候选</h2>
          {(() => {
            const candidate = workflow?.versions.filter((version) => version.origin === 'repair' && version.status === 'CANDIDATE').slice(-1)[0]
            if (candidate) {
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Pill text={`待审批候选 V${candidate.version}`} tone="warn" dot />
                    <Pill text={candidate.solution_valid ? '独立验证通过' : '未通过独立验证'} tone={candidate.solution_valid ? 'ok' : 'danger'} />
                    <Pill text={`Makespan ${candidate.makespan_slots ?? '—'} 槽`} />
                  </div>
                  <button className="om-btn" style={{ width: 'fit-content' }} onClick={() => onNavigate('replan')}>
                    前往审批 ›
                  </button>
                </div>
              )
            }
            if (pendingRepair?.result.solution_valid) {
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Pill
                      text={pendingRepair.result.status === 'OPTIMAL' ? '修复候选 · 已证明最优' : '修复候选 · 可行'}
                      tone="ok"
                      dot
                    />
                    <Pill text={`修复代价 ${pendingRepair.result.repair_cost_total}`} />
                  </div>
                  <span style={{ fontSize: '0.82rem', color: 'var(--text-2)' }}>
                    已生成并通过独立验证的修复候选等待登记审批；也可直接在科研智能体对话中完成登记。
                  </span>
                  <button className="om-btn" style={{ width: 'fit-content' }} onClick={() => onNavigate('diagnostics')}>
                    前往核对与登记 ›
                  </button>
                </div>
              )
            }
            if (latestApprovedRepair) {
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Pill text={`最近已批准修复 V${latestApprovedRepair.version}`} tone="ok" dot />
                    <Pill text={`Makespan ${latestApprovedRepair.makespan_slots ?? '—'} 槽`} />
                    <Pill text={latestApprovedRepair.proven_optimal ? '已证明最优' : '未证明最优'} tone={latestApprovedRepair.proven_optimal ? 'ok' : 'warn'} />
                  </div>
                  <span style={{ fontSize: '0.82rem', color: 'var(--text-2)' }}>
                    该修复方案已经你批准成为有效计划；当前没有新的待审批候选。
                  </span>
                </div>
              )
            }
            return (
              <Note>
                <Icon name="alert" size={18} />
                <span>
                  {workflow && workflow.versions.some((version) => version.origin === 'repair')
                    ? '修复候选均已处理（批准或拒绝）；谱系见「决策证据」页。新的故障或冲突可在上方智能体对话再次发起授权修复。'
                    : '尚无修复候选。设备故障或约束冲突时，可在上方智能体对话或「冲突诊断」页发起授权修复。'}
                </span>
              </Note>
            )
          })()}
        </section>
      </div>

      {/* ---- 实验计划与设备占用（全宽甘特：文字恒定字号 · 故障区间来自真实回放） ---- */}
      <section className="om-card" style={{ marginBottom: 20 }}>
        <h2 style={{ ...cardTitle, fontSize: '1.1rem' }}>
          实验计划与设备占用
          {!snapshot.results.effective?.version && solve?.schedule?.length && (
            <Pill text="待批准方案（尚未成为有效计划）" tone="warn" />
          )}
        </h2>
        {solve?.schedule?.length ? (
          (() => {
            const faults = (execution?.replay?.machines ?? [])
              .filter((machine) => machine.status === 'DOWN')
              .map((machine) => machine.outages[machine.outages.length - 1])
              .filter(Boolean)
              .map((outage) => ({
                machine_id: outage ? (outage as { machine_id?: string }).machine_id ?? '' : '',
                start_slot: outage?.start_slot ?? 0,
                end_slot: (outage as { end_slot?: number | null } | null)?.end_slot ?? null,
                confirmed: false,
              }))
            return (
              <GanttChart
                instance={instance}
                schedule={solve.schedule}
                faultWindows={faults}
                availabilityWindows={instance.machines.flatMap((machine) =>
                  machine.available_windows.map((window) => ({
                    machine_id: machine.machine_id,
                    start_slot: window.start_slot,
                    end_slot: window.end_slot,
                  })),
                )}
                executedStatus={Object.fromEntries(
                  (execution?.replay?.tasks ?? []).map((task) => [task.task_id, task.status]),
                )}
                timeOrigin={timeOrigin}
              />
            )
          })()
        ) : (
          <Note>
            <Icon name="gantt" size={18} />
            <span>尚未生成排程。到「智能排程」页求解，或加载示例项目后让智能体协助。</span>
          </Note>
        )}
      </section>

      {/* ---- 智能体分析结果（全宽，指标不再与甘特挤半宽卡片） ---- */}
      <section className="om-card" style={{ marginBottom: 20 }}>
        <h2 style={cardTitle}>智能体分析结果</h2>
        {analysis ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="grid grid-cols-5 gap-3">
              <MetricCard icon="shield" label="求解状态" value={analysis.status_label ?? '—'} note={analysis.solution_valid ? (analysis.validation_valid ? '独立验证通过' : '验证未通过') : '未产出可验证方案'} delay={0} />
              <MetricCard icon="tasks" label="授权调整项" value={analysis.chosen.length} note="经你授权并实际采用的调整" delay={40} />
              <MetricCard icon="branch" label="排程位移任务" value={analysis.changed_tasks} note="修复前后计划实际移位的任务数" delay={80} />
              <MetricCard icon="clock" label="Makespan（槽）" value={analysis.makespan_slots ?? '—'} note="修复后完工时间" delay={120} />
              <MetricCard icon="cpu" label="修复代价" value={analysis.repair_cost_total ?? '—'} note="授权调整的业务代价合计" delay={160} />
            </div>
            {analysis.event_note && (
              <div style={{ fontSize: 12.5, color: 'var(--text-3)' }}>{analysis.event_note}</div>
            )}
            <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
              结论只来自真实求解与独立验证；候选需经你批准才会成为当前计划。
            </div>
          </div>
        ) : (
          <Note>
            <Icon name="brain" size={18} />
            <span>尚未运行分析。在上方智能体输入需求（如报告设备故障），分析结果会显示在这里。</span>
          </Note>
        )}
      </section>

      {/* ---- 证据与合规 | 数据与隐私说明 ---- */}
      <div className="grid grid-cols-2 gap-5" style={{ alignItems: 'start' }}>
        <section className="om-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h2 style={cardTitle}>证据与合规</h2>
              <ul style={listStyle}>
                <li>求解依据与约束证据：{view.headline}；独立验证器逐条复核硬约束。</li>
                <li>审批记录可回溯：{workflow ? `${workflow.versions.length} 个计划版本谱系` : '尚无版本谱系'}。</li>
                <li>执行事件带哈希链：{events.length ? `${events.length} 条事件已入链` : '尚无执行事件'}。</li>
              </ul>
            </div>
            <button className="om-btn" onClick={() => onNavigate('evidence')} style={{ flex: '0 0 auto' }}>
              查看决策证据 ›
            </button>
          </div>
        </section>

        <section className="om-card">
          <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
            <img src={privacyArt} alt="" style={{ width: 64, flex: '0 0 auto', opacity: 0.95 }} />
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <h2 style={cardTitle}>数据与隐私说明</h2>
                <Pill text="云端部署 · 会话隔离" tone="ok" dot />
              </div>
              <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--text-2)', lineHeight: 1.7 }}>
                实例、求解结果、审批记录与执行事件保存在服务端数据库中，按会话隔离（独立 Cookie 会话，互相不可见），结束会话即清除。
                主动启用 AI 解析后仅发送必要文本与结构化字段，发送前对 API Key、手机号、邮箱、学号等结构化秘密做类型化脱敏；
                模型不会编造规程数值、恢复事实、代价或授权。
              </p>
            </div>
          </div>
        </section>
      </div>

      {synthetic && (
        <div style={{ marginTop: 16 }}>
          <Note tone="warn">
            <Icon name="alert" size={18} />
            <span>当前为合成示例数据（演示实验室项目），用于功能演示；可在「任务与资源」页导入你的真实项目数据。</span>
          </Note>
        </div>
      )}
      {isBlank && (
        <div style={{ marginTop: 16 }}>
          <Note>
            <Icon name="brain" size={18} />
            <span>
              空白工作区：先{' '}
              <button className="om-btn" style={{ padding: '2px 10px', fontSize: 12.5 }} onClick={loadDemo} disabled={demoBusy}>
                {demoBusy ? <Spinner /> : null}加载合成实验室案例
              </button>{' '}
              或到「任务与资源」导入数据。
            </span>
          </Note>
        </div>
      )}
    </>
  )
}

const cardTitle = {
  fontFamily: 'var(--font-display)',
  fontSize: '1rem',
  fontWeight: 600,
  margin: '0 0 12px',
} as const

const listStyle = {
  listStyle: 'disc',
  margin: 0,
  padding: 0,
  fontSize: '0.84rem',
  color: 'var(--text-2)',
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
} as const
