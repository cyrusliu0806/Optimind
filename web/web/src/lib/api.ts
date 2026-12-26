// Thin typed client for the local FastAPI backend; every mutation returns a fresh snapshot.

export interface Machine {
  machine_id: string
  name: string
  available_windows: { start_slot: number; end_slot: number }[]
  supported_task_types: string[]
}

export interface Task {
  task_id: string
  name: string
  task_type: string
  duration_slots: number
  eligible_machine_ids: string[]
  predecessors: string[]
  release_slot: number
  deadline_slot: number | null
  priority: number
}

// Protocol wait window on a direct precedence pair (experiment SOP).
// Values come from the recorded protocol source and are never relaxed
// automatically by the system.
export interface ProtocolDependency {
  predecessor_id: string
  successor_id: string
  min_lag_slots: number
  max_lag_slots: number | null
  source_reference: string | null
}

export interface Instance {
  instance_id: string
  horizon_slots: number
  slot_minutes: number
  machines: Machine[]
  tasks: Task[]
  protocol_dependencies?: ProtocolDependency[]
  metadata: Record<string, unknown>
}

export interface ScheduleEntry {
  task_id: string
  machine_id: string
  start_slot: number
  end_slot: number
}

export interface ValidationReport {
  valid: boolean
  checks: { name: string; passed: boolean; detail?: string }[]
}

export interface SolveResult {
  status: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'MODEL_INVALID' | 'UNKNOWN'
  schedule: ScheduleEntry[]
  makespan_slots: number | null
  objective_value: number | null
  best_bound: number | null
  wall_time_seconds: number
  solution_valid: boolean
  proven_optimal: boolean
  validation: ValidationReport | null
  diagnostic: string | null
}

export interface ReplanResult extends Omit<SolveResult, 'status'> {
  status: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'MODEL_INVALID' | 'UNKNOWN' | 'CONFLICT'
  makespan_change: number | null
  machine_changes: number
  start_changes: number
  total_start_shift: number
  disruption: number | null
  manual_decision_required: boolean
  messages: string[]
}

export interface Difference {
  target_id: string
  field: string
  before_json: string
  after_json: string
  source_text: string
}

export interface ParseOutcome {
  status: string
  messages: string[]
  provider: string
  total_seconds: number
}

export type ExecutionEventType =
  | 'TASK_STARTED'
  | 'TASK_COMPLETED'
  | 'TASK_DELAYED'
  | 'TASK_CANCELLED'
  | 'MACHINE_DOWN'
  | 'MACHINE_RECOVERED'

export interface ExecutionEventRow {
  event_id: string
  event_slot: number
  source: string
  event_type: ExecutionEventType
  task_id: string | null
  machine_id: string | null
  not_before_slot: number | null
  expected_end_slot: number | null
  expected_recovery_slot: number | null
}

export interface ExecutionTaskFact {
  task_id: string
  status: 'PENDING' | 'DELAYED' | 'RUNNING' | 'COMPLETED' | 'CANCELLED'
  planned: ScheduleEntry
  actual_machine_id: string | null
  actual_start_slot: number | null
  actual_end_slot: number | null
  expected_end_slot: number | null
}

export interface ExecutionView {
  events: ExecutionEventRow[]
  evidence: { format: string; count: number; chain_tail: string }
  replay: {
    now_slot: number
    tasks: ExecutionTaskFact[]
    machines: {
      machine_id: string
      status: 'UP' | 'DOWN'
      outages: { start_slot: number; end_slot: number | null; expected_recovery_slot: number | null }[]
    }[]
    conflicts: { code: string; message: string; task_ids?: string[] }[]
  } | null
  pending_decision: {
    reason: string
    message: string
    outages?: { machine_id: string; start_slot: number; expected_recovery_slot: number | null }[]
  } | null
  replan_result?: {
    status: string
    solution_valid: boolean
    manual_decision_required: boolean
    makespan_slots: number | null
    conflicts: { code: string; message: string }[]
    messages: string[]
    validation_valid: boolean | null
    total_time_seconds: number
    instance_changes_count: number
    final_vs_original: {
      task_id: string
      original: ScheduleEntry
      final: ScheduleEntry | null
    }[]
  } | null
}

/** The single effective plan: the approved version's stored plan, or the last
 * validated solve before any version exists. SolveResult-shaped so plan
 * consumers can treat both sources uniformly; `version`/`label` identify the
 * approved lineage entry when one exists. */
export interface EffectivePlan extends SolveResult {
  source: 'approved_version' | 'solve_result'
  version: number | null
  label: string | null
  validation_notes?: string[]
}

export interface RepairItem {
  item_id: string
  kind: 'deadline_shift' | 'release_shift' | 'downtime_adjust'
  target_id: string
  current_value: number
  alternatives: number[]
  cost: number
  source_reference?: string | null
  adjustment_basis?: string | null
}

export interface RepairView {
  result: {
    status: string
    stage_proofs?: Record<string, boolean>
    chosen: {
      item_id: string
      kind: string
      target_id: string
      from_value: number
      to_value: number
      cost: number
    }[]
    repair_cost_total: number
    schedule: ScheduleEntry[]
    makespan_slots: number | null
    proven_optimal: boolean
    solution_valid: boolean
    validation: { valid: boolean; violations: { code: string; message: string }[] } | null
    messages: string[]
    total_time_seconds: number
  }
  /** 服务端绑定信息（R4）：候选与生成时上下文绑定。 */
  repair_id?: string
  event_note?: string | null
  created_revision?: number | null
  base_revision: number | null
  items: RepairItem[]
  comparison: {
    task_id: string
    original: ScheduleEntry | null
    final: ScheduleEntry | null
    machine_changed: boolean
    start_changed: boolean
  }[]
}

// ---- R9 P0-C：三策略科研决策比较（与后端 /api/repair/compare 对齐） ----------

export type StrategyKey = 'cost_first' | 'makespan_first' | 'stability_first'

export interface StrategyResult {
  order?: string[]
  status: string
  solution_valid: boolean
  proven_optimal: boolean
  stage_proofs?: Record<string, boolean>
  repair_cost_total: number | null
  makespan_slots: number | null
  disruption: number | null
  chosen: ChosenAction[]
  changed_tasks: number
  validation: { valid: boolean } | null
  messages: string[]
  total_time_seconds: number
  error?: string
}

export interface RepairCompareView {
  strategies: Record<StrategyKey, StrategyResult>
  all_identical: boolean
  event_note?: string | null
  base_revision: number | null
  created_revision: number
  events_digest: string
  context_instance_hash: string
}

export interface Snapshot {
  instance: Instance
  instance_source: string
  editor_version: number
  provider: { ready: boolean; kind: string; base_url: string | null; model: string | null }
  agent: {
    outcome: ParseOutcome | null
    undo_batch_id: string | null
    clarification: { task_id: string; slots: number; source_text: string } | null
    pending: { batch_id: string; text: string; differences: Difference[] } | null
  }
  results: {
    solve: SolveResult | null
    effective: EffectivePlan | null
    replan: ReplanResult | null
    diagnosis: Record<string, unknown> | null
    scenario: Record<string, unknown> | null
    repair: RepairView | null
  }
  execution: ExecutionView | null
  workflow: WorkflowView | null
  agent_runs: AgentRunRecord[]
  workspace_revision: number
  /** P0-D: structured secret kinds redacted from the most recent free-text input. */
  privacy_kinds: string[]
}

export interface ToolCallRecord {
  step: number
  tool: string
  args_summary: string
  status: 'ok' | 'invalid_tool' | 'invalid_args' | 'error' | 'refused'
  output_summary: string
  seconds: number
  error: string | null
}

export interface AgentRunRecord {
  run_id: string
  ts: string
  goal: string
  stopped_reason: string | null
  model_calls: number
  candidate_version: number | null
  tools_used: string[]
  trace: { goal: string; calls: ToolCallRecord[]; finish_summary: string; steps_used: number }
}

export interface WorkflowView {
  instance_id: string
  current_version: number | null
  frozen_entries: number
  events: number
  versions: {
    version: number
    label: string
    origin: string
    status: 'CANDIDATE' | 'APPROVED' | 'SUPERSEDED' | 'REJECTED'
    makespan_slots: number | null
    proven_optimal: boolean
    solution_valid: boolean
    parent_version: number | null
    provenance: Record<string, unknown>
    notes: string[]
  }[]
}

async function post<T = Snapshot>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    let detail = `请求失败（${response.status}）`
    try {
      detail = (await response.json()).detail ?? detail
    } catch {
      /* keep default */
    }
    throw new Error(detail)
  }
  return response.json()
}

// ---- 统一智能体：与后端 /api/agent/unified 实际 JSON 逐字段对齐 --------------

/** 服务端真实工具步骤（前端不得虚构执行过程）。 */
export interface AgentStep {
  tool: string
  status: string
  summary: string
  seconds: number
}

export interface FaultAffectedTask {
  task_id: string
  name: string
  planned_start_slot: number
  planned_end_slot: number
  release_slot: number
  deadline_slot: number | null
  has_executed_fact: boolean
}

export interface FaultInfo {
  machine_id: string
  machine_name: string
  down_slot: number | null
  affected_tasks: FaultAffectedTask[]
}

export interface DeadlineTightTask {
  task_id: string
  name: string
  deadline_slot: number
  planned_end_slot: number
}

/** 修复意图缺授权时的确定性影响分析（预填授权卡片的事实底座）。 */
export interface RepairContext {
  faults: FaultInfo[]
  events_count: number
  has_effective_plan: boolean
  workflow_current_version: number | null
  pending_candidate_version: number | null
  protocol_dependency_count: number
  deadline_tight_tasks: DeadlineTightTask[]
}

export interface ChosenAction {
  item_id: string
  kind: string
  target_id: string
  from_value: number
  to_value: number
  cost: number
}

/** 修复结果的真实状态摘要：前端展示成功与否只以此为准。 */
export interface RepairResultSummary {
  status: string | null
  status_label: string | null
  proven_optimal: boolean
  solution_valid: boolean
  stage_proofs: Record<string, boolean>
  repair_cost_total: number | null
  makespan_slots: number | null
  validation_valid: boolean | null
  chosen: ChosenAction[]
  changed_tasks: number
  event_note: string | null
  repair_id: string | null
  created_revision: number | null
}

export type UnifiedIntent =
  | 'query'
  | 'repair'
  | 'repair_failed'
  | 'repair_authorization_needed'
  | 'clarify'
  | 'parse'
  | 'parse_unavailable'

export interface UnifiedResult {
  intent: UnifiedIntent
  note?: string
  required_fields?: string[]
  tasks?: number
  events?: number
  workflow_current?: number | null
  instance_source?: string
  faults?: FaultInfo[]
  deadline_tight_tasks?: DeadlineTightTask[]
  context?: RepairContext
  result_summary?: RepairResultSummary
  steps?: AgentStep[]
  status_code?: number
  snapshot?: Snapshot
}

/** 会话内的智能体对话轮次（仅存于当前页面状态，不发送到服务端持久化）。 */
export type AgentTurn =
  | { role: 'user'; text: string }
  | {
      role: 'agent'
      kind: UnifiedIntent | 'notice' | 'error'
      result?: UnifiedResult
      message?: string
    }

export const api = {
  state: async (): Promise<Snapshot> => {
    const response = await fetch('/api/state')
    if (!response.ok) throw new Error('无法连接本地求解服务')
    return response.json()
  },
  demo: (name: string) => post('/api/instance/demo', { name }),
  projectBlank: () => post('/api/project/blank', {}),
  importInstance: (instance: unknown) => post('/api/instance/import', instance),
  reset: () => post('/api/reset'),
  solve: (maxTimeSeconds: number) => post('/api/solve', { max_time_seconds: maxTimeSeconds }),
  diagnose: (maxTimeSeconds: number) => post('/api/diagnose', { max_time_seconds: maxTimeSeconds }),
  scenario: (kind: string, values: Record<string, unknown>, maxTimeSeconds = 10) =>
    post('/api/scenario', { kind, values, max_time_seconds: maxTimeSeconds }),
  parse: (text: string, enabled: boolean) => post('/api/agent/parse', { text, enabled }),
  clarifyConfirm: (attribute: string, text: string, enabled: boolean) =>
    post('/api/agent/clarify/confirm', { attribute, text, enabled }),
  clarifyCancel: () => post('/api/agent/clarify/cancel'),
  confirm: (batchId: string) => post('/api/agent/confirm', { batch_id: batchId }),
  cancelDraft: () => post('/api/agent/cancel'),
  undo: (batchId: string) => post('/api/agent/undo', { batch_id: batchId }),
  replan: (body: {
    current_slot: number
    failed_machine_id: string
    failure_start_slot: number
    failure_end_slot: number
    max_time_seconds: number
  }) => post('/api/replan', body),
  executionEvent: (body: {
    event_type: ExecutionEventType
    event_slot: number
    task_id?: string | null
    machine_id?: string | null
    not_before_slot?: number | null
    expected_end_slot?: number | null
    expected_recovery_slot?: number | null
  }) => post('/api/execution/event', body),
  executionReplan: (body: { now_slot?: number | null; max_time_seconds: number }) =>
    post('/api/execution/replan', body),
  executionClear: () => post('/api/execution/clear'),
  workflowStart: () => post('/api/workflow/start'),
  workflowProposeReplan: (body: { max_time_seconds: number }) =>
    post('/api/workflow/propose-replan', body),
  workflowApprove: (version: number, baseRevision?: number) =>
    post('/api/workflow/approve', {
      version,
      ...(baseRevision !== undefined ? { base_revision: baseRevision } : {}),
    }),
  workflowReject: (version: number, baseRevision?: number) =>
    post('/api/workflow/reject', {
      version,
      ...(baseRevision !== undefined ? { base_revision: baseRevision } : {}),
    }),
  agentResearch: (body: {
    goal: string
    now_slot?: number | null
    max_steps?: number
    max_model_calls?: number
    max_time_seconds?: number
    max_wall_seconds?: number
  }) => post('/api/agent/research', body),
  agentUnified: (body: { text: string; repair_items?: RepairItem[] }) =>
    post<UnifiedResult>('/api/agent/unified', body),
  sessionLogout: () => post<{ ok: boolean; terminated: string }>('/api/session/logout'),
  repairPropose: (body: {
    items: RepairItem[]
    base_revision?: number | null
    max_time_seconds?: number
    priority?: StrategyKey
  }) => post('/api/repair/propose', body),
  repairCompare: (body: { items: RepairItem[]; base_revision?: number | null; max_time_seconds?: number }) =>
    post<RepairCompareView>('/api/repair/compare', body),
  repairConfirm: (base_revision?: number | null) =>
    post('/api/repair/confirm', { base_revision: base_revision ?? null }),
  executionExport: async (): Promise<Record<string, unknown>> => {
    const response = await fetch('/api/execution/export')
    if (!response.ok) {
      let detail = '导出失败'
      try {
        detail = (await response.json()).detail ?? detail
      } catch {
        /* keep default */
      }
      throw new Error(detail)
    }
    return response.json()
  },
  transcribe: async (blob: Blob): Promise<string> => {
    const form = new FormData()
    form.append('audio', blob, 'clip.webm')
    const response = await fetch('/api/voice/transcribe', { method: 'POST', body: form })
    if (!response.ok) {
      let detail = '转写失败'
      try {
        detail = (await response.json()).detail ?? detail
      } catch {
        /* keep default */
      }
      throw new Error(detail)
    }
    return (await response.json()).text
  },
}

// ---- 展示辅助：与后端 presenters 同语义的状态文案 -----------------------------
export function solveView(result: SolveResult | ReplanResult | null) {
  if (!result) return { headline: '尚未求解', tone: 'muted' as const, proof: '—' }
  // /api/replan 的返回不携带 proven_optimal 字段（运行时 undefined）；
  // status === 'OPTIMAL' 同样代表已证明最优，否则有效重排会被误标为
  // 「不可行或被拒绝」（R12-RC1 浏览器闭环验收发现）。
  const proven = Boolean(result.proven_optimal) || result.status === 'OPTIMAL'
  if (proven) return { headline: '已证明最优', tone: 'ok' as const, proof: '已证明' }
  if (result.status === 'FEASIBLE')
    return { headline: '找到可行方案', tone: 'warn' as const, proof: '未证明' }
  if (result.status === 'CONFLICT')
    return { headline: '需要人工决策', tone: 'warn' as const, proof: '未证明' }
  if (result.status === 'UNKNOWN') return { headline: '状态未知', tone: 'muted' as const, proof: '—' }
  return { headline: '不可行或被拒绝', tone: 'danger' as const, proof: '—' }
}

export const FIELD_LABELS: Record<string, string> = {
  duration_slots: '工期（时间槽）',
  release_slot: '最早开始槽',
  deadline_slot: '最晚结束槽',
  predecessors: '前序任务',
  eligible_machine_ids: '允许设备',
  available_windows: '可用时间窗口',
}
