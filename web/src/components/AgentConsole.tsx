import { useEffect, useRef, useState } from 'react'

import type {
  AgentStep,
  AgentTurn,
  ChosenAction,
  FaultAffectedTask,
  RepairItem,
  Snapshot,
  UnifiedResult,
} from '../lib/api'
import { api } from '../lib/api'
import { Icon } from '../lib/icons'
import { Note, Pill, Spinner } from './ui'

// ---- 内部枚举的中文映射（界面不出现 intent/ 工具原始枚举） -----------------------

const KIND_LABEL: Record<string, string> = {
  query: '工作区查询',
  repair: '修复候选',
  repair_failed: '修复未执行',
  repair_authorization_needed: '需要你的授权',
  clarify: '需要补充信息',
  parse: '约束草案',
  parse_unavailable: '模型未启用',
  notice: '提示',
  error: '出错了',
}

const KIND_TONE: Record<string, 'ok' | 'warn' | 'danger' | 'muted'> = {
  query: 'muted',
  repair: 'ok',
  repair_failed: 'danger',
  repair_authorization_needed: 'warn',
  clarify: 'warn',
  parse: 'muted',
  parse_unavailable: 'warn',
  notice: 'ok',
  error: 'danger',
}

const STEP_STATUS_LABEL: Record<string, string> = {
  ok: '完成',
  error: '失败',
}

/** 服务端工具名 → 业务语言（原始工具名保留在技术详情中，禁止虚构）。 */
const TOOL_LABEL: Record<string, string> = {
  workspace_query: '查询科研工作区',
  fault_impact_analysis: '分析故障影响',
  event_context_replay: '核对实际执行事件',
  pmvr_propose: '计算最小代价修复',
  independent_validation: '独立验证方案',
  protocol_clarification_check: '核对规程等待语义',
  llm_parse: '模型解析约束',
}

const KIND_DISPLAY: Record<string, string> = {
  deadline_shift: '截止时间调整',
  release_shift: '最早开始调整',
  downtime_adjust: '设备窗口调整',
}

const EXAMPLE_PROMPTS = [
  '凝胶成像仪故障，分析受影响实验并给出最小代价调整方案',
  '查看当前实验进度',
  '样品制备完之后必须立即测试',
]

interface AuthRowState {
  kind: 'deadline_shift' | 'release_shift'
  alternatives: string
  cost: number
}

function statusTone(status: string | null | undefined, valid: boolean): 'ok' | 'warn' | 'danger' {
  if (status === 'OPTIMAL' && valid) return 'ok'
  if (status === 'FEASIBLE' && valid) return 'warn'
  return 'danger'
}

function StepsTrace({ steps }: { steps: AgentStep[] }) {
  const [open, setOpen] = useState(false)
  if (!steps.length) return null
  return (
    <div style={{ marginTop: 8 }}>
      <button
        className="om-choice"
        style={{ width: 'auto', padding: '4px 12px', fontSize: '0.78rem', color: 'var(--text-2)' }}
        onClick={() => setOpen((prev) => !prev)}
      >
        <Icon name="cpu" size={13} />
        执行过程（{steps.length} 步 · 服务端真实记录）
        <Icon name={open ? 'undo' : 'branch'} size={12} />
      </button>
      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
          {steps.map((step, index) => (
            <div
              key={index}
              style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: '0.8rem' }}
            >
              <span
                className="om-icon-chip"
                style={{ width: 22, height: 22, borderRadius: 6, flex: '0 0 auto' }}
              >
                <Icon name="cpu" size={12} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <strong style={{ color: 'var(--text)' }}>
                    {TOOL_LABEL[step.tool] ?? step.tool}
                  </strong>
                  <Pill
                    text={STEP_STATUS_LABEL[step.status] ?? step.status}
                    tone={step.status === 'ok' ? 'ok' : 'danger'}
                  />
                  {step.seconds > 0 && (
                    <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{step.seconds}s</span>
                  )}
                </div>
                <div style={{ color: 'var(--text-2)', fontSize: 12, marginTop: 2 }}>{step.summary}</div>
                <div style={{ color: 'var(--text-3)', fontSize: 11, marginTop: 1 }}>
                  技术详情：<code>{step.tool}</code>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function AffectedTaskList({ tasks }: { tasks: FaultAffectedTask[] }) {
  if (!tasks.length) return <span style={{ fontSize: 12.5, color: 'var(--text-3)' }}>按当前有效计划，该设备上没有受影响的任务。</span>
  return (
    <ul style={{ listStyle: 'none', margin: '4px 0 0', padding: 0, fontSize: '0.82rem', color: 'var(--text-2)', display: 'flex', flexDirection: 'column', gap: 4 }}>
      {tasks.map((task) => (
        <li key={task.task_id}>
          <strong style={{ color: 'var(--text)' }}>{task.name}</strong>
          （{task.task_id}）· 计划槽 {task.planned_start_slot}–{task.planned_end_slot}
          {task.deadline_slot !== null && ` · 截止槽 ${task.deadline_slot}`}
          {task.has_executed_fact && ' · 已有执行事实（冻结，不可调整）'}
        </li>
      ))}
    </ul>
  )
}

// ---- 授权确认卡：受影响任务为事实底座，数值由用户填写（权威输入） --------------

function AuthorizationCard({
  result,
  originalText,
  busy,
  onSubmit,
}: {
  result: UnifiedResult
  originalText: string
  busy: boolean
  onSubmit: (items: RepairItem[]) => void
}) {
  const context = result.context
  const adjustable = (context?.faults ?? []).flatMap((fault) =>
    fault.affected_tasks
      .filter((task) => !task.has_executed_fact)
      .map((task) => ({ fault, task })),
  )
  const [rows, setRows] = useState<Record<string, AuthRowState>>({})
  const [source, setSource] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  // 新的授权追问出现时，按受影响任务重置表单（替代值默认给"当前值 +4/+8"作为候选参考，
  // 用户可改；当前值/任务事实来自服务端，绝不由前端推断）。
  useEffect(() => {
    const next: Record<string, AuthRowState> = {}
    for (const { task } of adjustable) {
      const anchor =
        task.deadline_slot ?? task.planned_end_slot ?? 0
      next[task.task_id] = {
        kind: 'deadline_shift',
        alternatives: anchor > 0 ? `${anchor + 4}, ${anchor + 8}` : '4, 8',
        cost: 5,
      }
    }
    setRows(next)
    setSource('')
    setFormError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result])

  if (!context) return null

  function submit() {
    const items: RepairItem[] = []
    for (const { task } of adjustable) {
      const row = rows[task.task_id]
      if (!row) continue
      const alternatives = row.alternatives
        .split(/[,，\s]+/)
        .map((value) => Number.parseInt(value, 10))
        .filter((value) => Number.isFinite(value) && value >= 0)
      if (!alternatives.length) continue
      items.push({
        item_id: `agent-${row.kind}-${task.task_id}`,
        kind: row.kind,
        target_id: task.task_id,
        current_value:
          row.kind === 'deadline_shift'
            ? (task.deadline_slot ?? 0)
            : task.release_slot,
        alternatives,
        cost: row.cost,
        source_reference: source || null,
      })
    }
    if (!items.length) {
      setFormError('至少为一项受影响任务填写非负整数替代值（或确认不授权任何调整）。')
      return
    }
    if (!source.trim()) {
      setFormError('授权来源必填：授权留痕是审批与审计的依据（谁批准了这次调整）。')
      return
    }
    setFormError(null)
    onSubmit(items)
  }

  const frozenTasks = (context?.faults ?? []).flatMap((fault) =>
    fault.affected_tasks.filter((task) => task.has_executed_fact),
  )

  return (
    <div className="om-clarify-card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <Icon name="shield" size={16} />
        <strong style={{ fontSize: '0.92rem' }}>授权范围确认</strong>
      </div>
      <p style={{ margin: '0 0 10px', fontSize: '0.83rem', color: 'var(--text-2)', lineHeight: 1.65 }}>
        {result.note}
      </p>
      {adjustable.length === 0 && (
        <Note tone="warn">
          <Icon name="alert" size={18} />
          <span>
            当前没有可授权调整的受影响任务
            {frozenTasks.length > 0 && '（受影响任务均已有执行事实，已被冻结）'}
            。可先在「实验执行」页补充事件，或人工处置。
          </span>
        </Note>
      )}
      {adjustable.map(({ fault, task }) => {
        const row = rows[task.task_id]
        if (!row) return null
        return (
          <div
            key={`${fault.machine_id}-${task.task_id}`}
            style={{
              border: '1px solid var(--border)',
              borderRadius: 8,
              background: 'var(--surface)',
              padding: '10px 12px',
              marginBottom: 8,
            }}
          >
            <div style={{ fontSize: '0.85rem', marginBottom: 8 }}>
              <strong>{task.name}</strong>
              <span style={{ color: 'var(--text-3)', fontSize: 12 }}>
                {' '}
                · 设备 {fault.machine_name} · 计划槽 {task.planned_start_slot}–
                {task.planned_end_slot}
                {task.deadline_slot !== null && ` · 当前截止槽 ${task.deadline_slot}`}
                {` · 当前最早开始槽 ${task.release_slot}`}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 90px', gap: 8 }}>
              <label style={authField}>
                授权调整类型
                <select
                  className="om-input"
                  value={row.kind}
                  onChange={(event) =>
                    setRows((prev) => ({
                      ...prev,
                      [task.task_id]: { ...row, kind: event.target.value as AuthRowState['kind'] },
                    }))
                  }
                >
                  <option value="deadline_shift">放宽硬截止</option>
                  <option value="release_shift">提前最早开始</option>
                </select>
              </label>
              <label style={authField}>
                授权替代值（时间槽，逗号分隔）
                <input
                  className="om-input"
                  value={row.alternatives}
                  onChange={(event) =>
                    setRows((prev) => ({
                      ...prev,
                      [task.task_id]: { ...row, alternatives: event.target.value },
                    }))
                  }
                />
              </label>
              <label style={authField}>
                业务代价
                <input
                  className="om-input"
                  type="number"
                  min={0}
                  value={row.cost}
                  onChange={(event) =>
                    setRows((prev) => ({
                      ...prev,
                      [task.task_id]: { ...row, cost: Number.parseInt(event.target.value, 10) || 0 },
                    }))
                  }
                />
              </label>
            </div>
          </div>
        )
      })}
      {adjustable.length > 0 && (
        <label style={{ ...authField, marginBottom: 8 }}>
          授权来源（必填 · 谁批准了这次调整）
          <input
            className="om-input"
            value={source}
            onChange={(event) => setSource(event.target.value)}
            placeholder="如：课题组长 2026-12-07 口头确认"
          />
        </label>
      )}
      {formError && (
        <p style={{ color: 'var(--red)', fontSize: 12.5, margin: '0 0 8px' }}>{formError}</p>
      )}
      {adjustable.length > 0 && (
        <button className="om-btn om-btn-primary" onClick={submit} disabled={busy}>
          {busy ? <Spinner /> : <Icon name="shield" size={15} />}
          确认授权并发起 PMVR 修复
        </button>
      )}
      <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 8 }}>
        授权数值是权威输入：智能体不会代填替代值、代价或来源；真实故障停机不可作为调整候选。
        原始需求：「{originalText}」
      </div>
    </div>
  )
}

// ---- 修复结果卡：成功与否严格按服务端真实求解/验证状态渲染 ----------------------

function chosenDisplay(action: ChosenAction, snapshot: Snapshot): string {
  const kindText = KIND_DISPLAY[action.kind] ?? action.kind
  const task = snapshot.instance.tasks.find((candidate) => candidate.task_id === action.target_id)
  const machine = snapshot.instance.machines.find((candidate) => candidate.machine_id === action.target_id)
  const targetName = task?.name ?? machine?.name ?? action.target_id
  return `${targetName} · ${kindText}`
}

function RepairResultCard({
  result,
  snapshot,
  busy,
  onSnapshot,
  onThread,
}: {
  result: UnifiedResult
  snapshot: Snapshot
  busy: boolean
  onSnapshot: (next: Snapshot) => void
  onThread: (turn: AgentTurn) => void
}) {
  const [actionError, setActionError] = useState<string | null>(null)
  const summary = result.result_summary
  if (!summary) return null
  const pendingCandidate = snapshot.workflow?.versions.find(
    (version) => version.origin === 'repair' && version.status === 'CANDIDATE',
  )
  const nextVersion = (snapshot.workflow?.versions.length ?? 0) + 1

  async function registerCandidate() {
    setActionError(null)
    try {
      const next = await api.repairConfirm(snapshot.workspace_revision)
      onSnapshot(next)
      const candidate = next.workflow?.versions.find(
        (version) => version.origin === 'repair' && version.status === 'CANDIDATE',
      )
      onThread({
        role: 'agent',
        kind: 'notice',
        message: candidate
          ? `修复候选已登记为待批准版本 V${candidate.version}（独立验证通过才会放开批准按钮）。批准前当前计划不变。`
          : next.workflow?.current_version
            ? `该修复已成为首个有效计划 V${next.workflow.current_version}（首次计划路径：此前不存在任何批准版本）。`
            : '修复结果已处理：工作区已更新。',
      })
    } catch (err) {
      setActionError(String((err as Error).message))
    }
  }

  async function decide(kind: 'approve' | 'reject', version: number) {
    setActionError(null)
    try {
      const revision = snapshot.workspace_revision
      onSnapshot(
        kind === 'approve'
          ? await api.workflowApprove(version, revision)
          : await api.workflowReject(version, revision),
      )
      onThread({
        role: 'agent',
        kind: 'notice',
        message:
          kind === 'approve'
            ? `候选 V${version} 已批准为当前有效计划；执行证据与审批记录已入工作区。`
            : `候选 V${version} 已拒绝；当前有效计划不变。`,
      })
    } catch (err) {
      setActionError(String((err as Error).message))
    }
  }

  const proofPills = Object.entries(summary.stage_proofs)
  const allProved = proofPills.length > 0 && proofPills.every(([, proved]) => proved)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Pill
          text={`求解状态：${summary.status_label ?? summary.status ?? '未知'}`}
          tone={statusTone(summary.status, summary.solution_valid)}
          dot
        />
        {summary.solution_valid && (
          <Pill
            text={summary.validation_valid ? '独立验证通过' : '独立验证未通过'}
            tone={summary.validation_valid ? 'ok' : 'danger'}
          />
        )}
        {summary.repair_cost_total !== null && (
          <Pill text={`修复代价 ${summary.repair_cost_total}`} />
        )}
        {summary.makespan_slots !== null && <Pill text={`Makespan ${summary.makespan_slots} 槽`} />}
        {allProved && <Pill text="三阶段逐级证明" tone="ok" />}
        {summary.changed_tasks > 0 && <Pill text={`计划变更 ${summary.changed_tasks} 项`} />}
      </div>
      <p style={{ margin: 0, fontSize: '0.85rem', lineHeight: 1.65, color: 'var(--text-2)' }}>
        {result.note}
      </p>
      {summary.event_note && (
        <div style={{ fontSize: 12.5, color: 'var(--text-3)' }}>{summary.event_note}</div>
      )}
      {summary.chosen.length > 0 && (
        <table className="om-table">
          <thead>
            <tr>
              <th>授权调整项</th>
              <th>从</th>
              <th>到</th>
              <th>代价</th>
            </tr>
          </thead>
          <tbody>
            {summary.chosen.map((action) => (
              <tr key={action.item_id}>
                <td>
                  {chosenDisplay(action, snapshot)}
                  <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{action.item_id}</div>
                </td>
                <td>{action.from_value}</td>
                <td>{action.to_value}</td>
                <td>{action.cost}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!summary.solution_valid && !summary.chosen.length && (
        <Note tone="danger">
          <Icon name="alert" size={18} />
          <span>该授权范围内未产出可登记的可行修复；可扩大授权范围、先处理执行事件，或人工处置。</span>
        </Note>
      )}
      {actionError && (
        <Note tone="danger">
          <Icon name="alert" size={18} />
          <span>{actionError}</span>
        </Note>
      )}
      {summary.solution_valid && !pendingCandidate && snapshot.results.repair && (
        <button className="om-btn om-btn-primary" onClick={registerCandidate} disabled={busy}>
          {busy ? <Spinner /> : <Icon name="check" size={15} />}
          登记为待批准候选（V{nextVersion}，批准前当前计划不变）
        </button>
      )}
      {pendingCandidate && (
        <div
          style={{
            border: '1px solid #bbf7d0',
            background: 'var(--ok-soft)',
            borderRadius: 8,
            padding: '10px 14px',
          }}
        >
          <div style={{ fontSize: '0.88rem', fontWeight: 600, marginBottom: 8 }}>
            待审批候选 V{pendingCandidate.version}（{pendingCandidate.label}）
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <Pill
              text={pendingCandidate.solution_valid ? '独立验证通过' : '未通过独立验证'}
              tone={pendingCandidate.solution_valid ? 'ok' : 'danger'}
            />
            <Pill text={`Makespan ${pendingCandidate.makespan_slots ?? '—'} 槽`} />
            <Pill text={pendingCandidate.proven_optimal ? '已证明最优' : '未证明最优'} tone={pendingCandidate.proven_optimal ? 'ok' : 'warn'} />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="om-btn om-btn-primary"
              onClick={() => decide('approve', pendingCandidate.version)}
              disabled={busy || !pendingCandidate.solution_valid}
            >
              {busy ? <Spinner /> : <Icon name="check" size={15} />}
              批准为当前计划
            </button>
            <button
              className="om-btn om-btn-danger"
              onClick={() => decide('reject', pendingCandidate.version)}
              disabled={busy}
            >
              <Icon name="undo" size={15} /> 拒绝
            </button>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 8 }}>
            智能体只能产出候选；批准权在你。审批记录会进入「决策证据」页。
          </div>
        </div>
      )}
    </div>
  )
}

// ---- 主控制台 ----------------------------------------------------------------

export function AgentConsole({
  snapshot,
  onSnapshot,
  onNavigate,
  thread,
  setThread,
  variant = 'full',
  pendingPrompt = null,
  onPendingPromptConsumed,
}: {
  snapshot: Snapshot
  onSnapshot: (next: Snapshot) => void
  onNavigate: (page: string) => void
  thread: AgentTurn[]
  setThread: (update: (prev: AgentTurn[]) => AgentTurn[]) => void
  variant?: 'compact' | 'full'
  pendingPrompt?: string | null
  onPendingPromptConsumed?: () => void
}) {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState<'send' | 'auth' | 'confirm' | null>(null)
  const composingRef = useRef(false)
  const threadEndRef = useRef<HTMLDivElement | null>(null)
  const consumedPromptRef = useRef<string | null>(null)
  const isBlank = snapshot.instance.tasks.length === 0

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [thread.length])

  // 首页快速入口带来的提问：挂载后自动发送一次（防重复消费）。
  useEffect(() => {
    if (!pendingPrompt || busy) return
    if (consumedPromptRef.current === pendingPrompt) return
    consumedPromptRef.current = pendingPrompt
    onPendingPromptConsumed?.()
    void send(pendingPrompt)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt])

  const lastAuthTurn = [...thread]
    .reverse()
    .find((turn) => turn.role === 'agent' && turn.kind === 'repair_authorization_needed')
  const authOriginalText = (() => {
    if (!lastAuthTurn) return ''
    const index = thread.indexOf(lastAuthTurn)
    for (let i = index - 1; i >= 0; i -= 1) {
      const turn = thread[i]
      if (turn.role === 'user') return turn.text
    }
    return ''
  })()

  async function send(text: string, repairItems?: RepairItem[]) {
    const trimmed = text.trim()
    if (!trimmed || busy) return
    setBusy(repairItems ? 'auth' : 'send')
    setThread((prev) => [...prev, { role: 'user', text: trimmed }])
    try {
      const result = await api.agentUnified({
        text: trimmed,
        ...(repairItems ? { repair_items: repairItems } : {}),
      })
      setThread((prev) => [...prev, { role: 'agent', kind: result.intent, result }])
      if (result.snapshot) onSnapshot(result.snapshot)
      if (result.intent !== 'repair_authorization_needed') setInput('')
    } catch (err) {
      setThread((prev) => [
        ...prev,
        { role: 'agent', kind: 'error', message: String((err as Error).message) },
      ])
    } finally {
      setBusy(null)
    }
  }

  function renderAgentTurn(turn: AgentTurn & { role: 'agent' }) {
    const result = turn.result
    return (
      <div className="om-msg om-msg-system" style={{ maxWidth: variant === 'compact' ? '96%' : '92%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <span
            className="om-icon-chip"
            style={{ width: 22, height: 22, borderRadius: 6 }}
          >
            <Icon name="brain" size={13} />
          </span>
          <Pill text={KIND_LABEL[turn.kind] ?? turn.kind} tone={KIND_TONE[turn.kind] ?? 'muted'} />
        </div>
        {turn.kind === 'error' && (
          <p style={{ margin: 0, color: 'var(--red)', fontSize: '0.85rem' }}>{turn.message}</p>
        )}
        {turn.kind === 'notice' && (
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-2)', lineHeight: 1.65 }}>
            {turn.message}
          </p>
        )}
        {turn.kind === 'query' && result && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <p style={{ margin: 0, fontSize: '0.85rem', lineHeight: 1.65 }}>{result.note}</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Pill text={`任务 ${result.tasks ?? 0} 项`} />
              <Pill text={`执行事件 ${result.events ?? 0} 条`} tone={result.events ? 'ok' : 'warn'} />
              <Pill
                text={result.workflow_current ? `有效计划 V${result.workflow_current}` : '尚无批准版本'}
                tone={result.workflow_current ? 'ok' : 'warn'}
              />
            </div>
            {(result.faults?.length ?? 0) > 0 && (
              <div>
                {result.faults!.map((fault) => (
                  <div key={fault.machine_id} style={{ marginBottom: 6 }}>
                    <Pill text={`故障设备：${fault.machine_name}`} tone="danger" />
                    <AffectedTaskList tasks={fault.affected_tasks} />
                  </div>
                ))}
              </div>
            )}
            {(result.deadline_tight_tasks?.length ?? 0) > 0 && (
              <div style={{ fontSize: 12.5, color: 'var(--text-3)' }}>
                贴截止任务（零冗余）：
                {result.deadline_tight_tasks!.map((task) => task.name).join('、')}
              </div>
            )}
          </div>
        )}
        {turn.kind === 'repair_authorization_needed' && result && (
          <AuthorizationCard
            result={result}
            originalText={authOriginalText}
            busy={busy === 'auth'}
            onSubmit={(items) => void send(authOriginalText, items)}
          />
        )}
        {turn.kind === 'repair' && result && (
          <RepairResultCard
            result={result}
            snapshot={snapshot}
            busy={busy === 'confirm'}
            onSnapshot={(next) => {
              onSnapshot(next)
            }}
            onThread={(turn2) => setThread((prev) => [...prev, turn2])}
          />
        )}
        {(turn.kind === 'repair_failed' || turn.kind === 'parse_unavailable') && result && (
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-2)', lineHeight: 1.65 }}>
            {result.note}
          </p>
        )}
        {turn.kind === 'clarify' && result && (
          <div>
            <p style={{ margin: '0 0 6px', fontSize: '0.85rem', lineHeight: 1.65 }}>
              {result.snapshot?.agent.outcome?.messages?.join(' ') ?? result.note}
            </p>
            <div style={{ fontSize: 12.5, color: 'var(--text-3)' }}>
              请用一句话明确数值语义（如「工序 A 结束后至少等 2 个时间槽再开始工序 B」）后重新发送。
            </div>
          </div>
        )}
        {turn.kind === 'parse' && result && (
          <div>
            <p style={{ margin: '0 0 8px', fontSize: '0.85rem', lineHeight: 1.65 }}>
              {result.snapshot?.agent.outcome?.messages?.join(' ') || '已产出待确认约束草案。'}
            </p>
            {result.snapshot?.agent.pending ? (
              <button className="om-btn" onClick={() => onNavigate('agent')} disabled={busy !== null}>
                前往「约束助手」确认草案（{result.snapshot.agent.pending.differences.length} 项变更）
              </button>
            ) : (
              <button className="om-btn" onClick={() => onNavigate('agent')} disabled={busy !== null}>
                前往「约束助手」查看
              </button>
            )}
          </div>
        )}
        {result?.steps && <StepsTrace steps={result.steps} />}
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          maxHeight: variant === 'compact' ? 440 : 560,
          overflowY: 'auto',
          padding: '2px 4px',
        }}
      >
        {thread.length === 0 && (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-3)', lineHeight: 1.7 }}>
            {isBlank
              ? '当前是空白工作区：先在下方加载示例项目或导入数据，再用自然语言提问或报告异常。'
              : '试试描述你的需求或异常，例如：「凝胶成像仪故障，分析受影响实验并给出最小代价调整方案」。智能体会先查工作区与规程，再向你请求授权——不会擅自调整计划。'}
          </div>
        )}
        {thread.map((turn, index) =>
          turn.role === 'user' ? (
            <div key={index} className="om-msg om-msg-user" style={{ maxWidth: '86%' }}>
              {turn.text}
            </div>
          ) : (
            <div key={index}>{renderAgentTurn(turn)}</div>
          ),
        )}
        <div ref={threadEndRef} />
      </div>

      {thread.length === 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {EXAMPLE_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              className="om-choice"
              style={{ width: 'auto', padding: '5px 12px', fontSize: '0.78rem', color: 'var(--text-2)' }}
              onClick={() => setInput(prompt)}
              disabled={busy !== null}
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <textarea
          className="om-textarea"
          style={{ minHeight: variant === 'compact' ? 64 : 88, flex: 1 }}
          placeholder={
            isBlank
              ? '先加载示例项目或导入数据，然后在这里描述需求或异常…'
              : '描述科研需求或异常：查询进度、报告设备故障、提出调整需求…'
          }
          value={input}
          maxLength={2000}
          onChange={(event) => setInput(event.target.value)}
          onCompositionStart={() => {
            composingRef.current = true
          }}
          onCompositionEnd={() => {
            composingRef.current = false
          }}
          onKeyDown={(event) => {
            // IME 组合期 Enter 不提交（中文输入法回车选字）。
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !composingRef.current &&
              !(event.nativeEvent as KeyboardEvent).isComposing
            ) {
              event.preventDefault()
              void send(input)
            }
          }}
          disabled={busy !== null}
        />
        <button
          className="om-btn om-btn-primary"
          style={{ height: 42, padding: '0 20px' }}
          onClick={() => void send(input)}
          disabled={busy !== null || !input.trim()}
        >
          {busy ? <Spinner /> : <Icon name="send" size={15} />}
          {busy ? '分析中…' : '开始分析'}
        </button>
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--text-3)', lineHeight: 1.6 }}>
        智能体的每一步工具调用与数值结论都来自服务端真实执行；修复需要你显式授权调整集合并批准候选；
        模型不会编造规程数值、恢复事实、代价或授权。
      </div>
    </div>
  )
}

const authField = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  fontSize: '0.78rem',
  color: 'var(--text-2)',
} as const
