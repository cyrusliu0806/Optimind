import { useState } from 'react'

import type { RepairCompareView, RepairItem, Snapshot, StrategyKey } from '../lib/api'
import { api } from '../lib/api'
import { Icon } from '../lib/icons'
import { Note, PageHeader, Pill, Spinner } from '../components/ui'

interface ConditionInfo {
  condition_id: string
  kind: string
  summary: string
}

interface DiagnosisReport {
  status: string
  conflict_label: string
  conflict_condition_ids: string[]
  affected_task_ids: string[]
  conditions: ConditionInfo[]
  minimal_relaxations?: { description: string; makespan_slots?: number | null }[]
  messages?: string[]
}

interface ScenarioComparison {
  change: { scenario_id: string; description: string }
  makespan_change_slots: number | null
  feasibility_changed: boolean | null
  feasibility_after: string
  original_result: { makespan_slots: number | null }
  result: { makespan_slots: number | null; status: string }
}

const KIND_DISPLAY: Record<string, string> = {
  deadline_shift: '截止时间调整',
  release_shift: '最早开始调整',
  downtime_adjust: '设备窗口调整',
}

const STRATEGY_LABEL: Record<StrategyKey, string> = {
  cost_first: '代价优先',
  makespan_first: '工期优先',
  stability_first: '稳定性优先',
}

const STRATEGY_HINT: Record<StrategyKey, string> = {
  cost_first: '字典序：修复代价 → 完工 → 扰动',
  makespan_first: '字典序：完工 → 修复代价 → 扰动',
  stability_first: '字典序：扰动 → 修复代价 → 完工',
}

function chosenLabel(action: { kind: string; target_id: string }, instance: Snapshot['instance']): string {
  const kindText = KIND_DISPLAY[action.kind] ?? action.kind
  const task = instance.tasks.find((candidate) => candidate.task_id === action.target_id)
  const machine = instance.machines.find((candidate) => candidate.machine_id === action.target_id)
  return `${task?.name ?? machine?.name ?? action.target_id} · ${kindText}`
}

export function DiagnosticsPage({
  snapshot,
  onSnapshot,
}: {
  snapshot: Snapshot
  onSnapshot: (next: Snapshot) => void
}) {
  const [busy, setBusy] = useState<'diagnose' | 'scenario' | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 反事实表单：deadline / extend_availability / downtime
  const [kind, setKind] = useState<'change_deadline' | 'extend_availability' | 'downtime'>('change_deadline')
  const [taskId, setTaskId] = useState(snapshot.instance.tasks[0]?.task_id ?? '')
  const [machineId, setMachineId] = useState(snapshot.instance.machines[0]?.machine_id ?? '')
  const [slotA, setSlotA] = useState(8)
  const [slotB, setSlotB] = useState(12)

  const diagnosis = snapshot.results.diagnosis as DiagnosisReport | null
  const scenario = snapshot.results.scenario as { scenarios: ScenarioComparison[] } | null
  const solve = snapshot.results.effective ?? snapshot.results.solve
  const repair = snapshot.results.repair
  const nextVersion = (snapshot.workflow?.versions.length ?? 0) + 1

  // ---- R3 PMVR：授权调整修复（候选来自真实求解；未经确认不改变当前计划） ----
  const [repairBusy, setRepairBusy] = useState<'propose' | 'confirm' | 'compare' | null>(null)
  const [repairError, setRepairError] = useState<string | null>(null)
  const [rKind, setRKind] = useState<RepairItem['kind']>('deadline_shift')
  const [rTarget, setRTarget] = useState(snapshot.instance.tasks[0]?.task_id ?? '')
  const [rAlt, setRAlt] = useState('')
  const [rCost, setRCost] = useState(5)
  const [rSource, setRSource] = useState('')
  // ---- R9 P0-C：三策略比较 ----
  const [comparison, setComparison] = useState<RepairCompareView | null>(null)
  const [compareError, setCompareError] = useState<string | null>(null)

  function buildRepairItem(): RepairItem | null {
    const alternatives = rAlt
      .split(/[,，\s]+/)
      .map((value) => Number.parseInt(value, 10))
      .filter((value) => Number.isFinite(value) && value >= 0)
    if (!alternatives.length) return null
    const instance = snapshot.instance
    if (rKind === 'downtime_adjust') {
      const machine = instance.machines.find((m) => m.machine_id === rTarget)
      if (!machine || machine.available_windows.length !== 1) return null
      return {
        item_id: `ui-${rKind}-${rTarget}`,
        kind: rKind,
        target_id: rTarget,
        current_value: machine.available_windows[0].end_slot,
        alternatives,
        cost: rCost,
        adjustment_basis: 'authorized_appointment',
        source_reference: rSource || null,
      }
    }
    const task = instance.tasks.find((t) => t.task_id === rTarget)
    if (!task) return null
    return {
      item_id: `ui-${rKind}-${rTarget}`,
      kind: rKind,
      target_id: rTarget,
      current_value:
        rKind === 'deadline_shift'
          ? (task.deadline_slot ?? 0)
          : (task.release_slot ?? 0),
      alternatives,
      cost: rCost,
      source_reference: rSource || null,
    }
  }

  async function proposeRepair(priority?: StrategyKey) {
    const item = buildRepairItem()
    if (!item) {
      setRepairError('请完整填写替代值（逗号分隔的非负整数）与有效目标。')
      return
    }
    if (!rSource.trim()) {
      setRepairError('授权来源必填：授权留痕是审批与审计的依据（谁批准了这次调整）。')
      return
    }
    item.source_reference = rSource
    setRepairBusy('propose')
    setRepairError(null)
    try {
      onSnapshot(
        await api.repairPropose({
          items: [item],
          base_revision: snapshot.workspace_revision,
          max_time_seconds: 10,
          ...(priority ? { priority } : {}),
        }),
      )
    } catch (err) {
      setRepairError(String((err as Error).message))
    } finally {
      setRepairBusy(null)
    }
  }

  async function runCompare() {
    const item = buildRepairItem()
    if (!item) {
      setCompareError('请完整填写替代值（逗号分隔的非负整数）与有效目标。')
      return
    }
    if (!rSource.trim()) {
      setCompareError('授权来源必填：三种策略使用同一个授权集合。')
      return
    }
    item.source_reference = rSource
    setRepairBusy('compare')
    setCompareError(null)
    try {
      setComparison(
        await api.repairCompare({
          items: [item],
          base_revision: snapshot.workspace_revision,
          max_time_seconds: 10,
        }),
      )
    } catch (err) {
      setCompareError(String((err as Error).message))
    } finally {
      setRepairBusy(null)
    }
  }

  async function confirmRepair() {
    setRepairBusy('confirm')
    setRepairError(null)
    try {
      onSnapshot(await api.repairConfirm(snapshot.workspace_revision))
    } catch (err) {
      setRepairError(String((err as Error).message))
    } finally {
      setRepairBusy(null)
    }
  }

  async function runDiagnose() {
    setBusy('diagnose')
    setError(null)
    try {
      onSnapshot(await api.diagnose(10))
    } catch (err) {
      setError(String((err as Error).message))
    } finally {
      setBusy(null)
    }
  }

  async function runScenario() {
    setBusy('scenario')
    setError(null)
    try {
      const values =
        kind === 'change_deadline'
          ? {
              scenario_id: `web-${kind}`,
              description: 'Web 控制台反事实',
              task_id: taskId,
              deadline_slot: slotA,
            }
          : {
              scenario_id: `web-${kind}`,
              description: 'Web 控制台反事实',
              machine_id: machineId,
              start_slot: slotA,
              end_slot: slotB,
            }
      onSnapshot(await api.scenario(kind, values))
    } catch (err) {
      setError(String((err as Error).message))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader
        kicker="Conflict evidence & counterfactuals"
        title="冲突诊断与方案比较"
        subtitle="不可行时定位充分冲突集；单变量反事实与同一基线对比，不推断财务收益。"
        chips={<Pill text={solve ? '基线：当前求解结果' : '诊断直接求解当前实例'} tone="muted" />}
      />

        {/* ---- R3 PMVR：授权调整修复 ---- */}
        <section className="om-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <h2 style={cardTitle}>授权调整修复（最小代价候选）</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                className="om-btn"
                onClick={runCompare}
                disabled={repairBusy !== null}
              >
                {repairBusy === 'compare' ? <Spinner /> : <Icon name="chart" size={15} />}
                比较三策略
              </button>
              <button
                className="om-btn om-btn-primary"
                onClick={() => void proposeRepair()}
                disabled={repairBusy !== null}
              >
                {repairBusy === 'propose' ? <Spinner /> : <Icon name="branch" size={15} />}
                计算修复候选
              </button>
            </div>
          </div>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-2)', margin: '0 0 10px', lineHeight: 1.6 }}>
            声明一项<strong>经你授权</strong>的调整（截止时间 / 最早开始 / 经授权的窗口调整）。
            「比较三策略」在完全相同的约束、授权与预算下运行三种字典序（代价 / 工期 / 稳定性优先），
            差异只来自你的偏好；「计算修复候选」按代价优先登记可审批候选。
            真实设备故障停机不可作为调整候选；未经确认不会改变当前有效计划。
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
            <label style={fieldLabel}>
              调整类型
              <select className="om-input" value={rKind} onChange={(e) => setRKind(e.target.value as RepairItem['kind'])}>
                <option value="deadline_shift">放宽硬截止</option>
                <option value="release_shift">提前最早开始</option>
                <option value="downtime_adjust">窗口调整（仅授权预约）</option>
              </select>
            </label>
            <label style={fieldLabel}>
              目标
              <select className="om-input" value={rTarget} onChange={(e) => setRTarget(e.target.value)}>
                {rKind === 'downtime_adjust'
                  ? snapshot.instance.machines.map((m) => (
                      <option key={m.machine_id} value={m.machine_id}>{m.name}</option>
                    ))
                  : snapshot.instance.tasks.map((t) => (
                      <option key={t.task_id} value={t.task_id}>{t.name}</option>
                    ))}
              </select>
            </label>
            <label style={fieldLabel}>
              替代值（逗号分隔，时间槽）
              <input className="om-input" value={rAlt} onChange={(e) => setRAlt(e.target.value)} placeholder="如 10, 12" />
            </label>
            <label style={fieldLabel}>
              业务代价
              <input
                className="om-input"
                type="number"
                min={0}
                value={rCost}
                onChange={(e) => setRCost(Number.parseInt(e.target.value, 10) || 0)}
              />
            </label>
          </div>
          <label style={{ ...fieldLabel, marginBottom: 8 }}>
            授权来源（必填 · 用于授权审计留痕）
            <input
              className="om-input"
              value={rSource}
              onChange={(e) => setRSource(e.target.value)}
              placeholder="如：项目负责人 2026-12-06 口头确认"
            />
          </label>
          {compareError && (
            <Note tone="danger">
              <Icon name="alert" size={18} />
              <span>{compareError}</span>
            </Note>
          )}
          {comparison && (
            <div style={{ marginTop: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.9rem' }}>三策略比较（同一约束 · 同一授权 · 同一预算）</strong>
                {comparison.event_note && <Pill text="事件感知上下文" tone="warn" dot />}
              </div>
              {comparison.all_identical && (
                <Note tone="ok">
                  <Icon name="check" size={18} />
                  <span>三种策略得到完全相同的方案——该授权集合下偏好不影响结论，如实展示，不制造差异。</span>
                </Note>
              )}
              <div className="grid grid-cols-3 gap-3">
                {(Object.keys(STRATEGY_LABEL) as StrategyKey[]).map((key) => {
                  const strategy = comparison.strategies[key]
                  if (strategy.error) {
                    return (
                      <div key={key} className="om-metric" style={{ minHeight: 120 }}>
                        <div className="om-metric-top">
                          <span className="om-metric-label">{STRATEGY_LABEL[key]}</span>
                        </div>
                        <Note tone="warn">
                          <Icon name="alert" size={16} />
                          <span>{strategy.error}</span>
                        </Note>
                      </div>
                    )
                  }
                  const valid = strategy.solution_valid
                  const bestCost =
                    !comparison.all_identical &&
                    valid &&
                    strategy.repair_cost_total !== null &&
                    strategy.repair_cost_total <= Math.min(
                      ...Object.values(comparison.strategies)
                        .filter((s) => s.solution_valid && s.repair_cost_total !== null)
                        .map((s) => s.repair_cost_total as number),
                    )
                  return (
                    <div key={key} className="om-metric" style={{ minHeight: 120, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div className="om-metric-top">
                        <span className="om-metric-label" style={{ fontWeight: 600, color: 'var(--text)' }}>
                          {STRATEGY_LABEL[key]}
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{STRATEGY_HINT[key]}</div>
                      {valid ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }}>
                          <span>
                            修复代价 <strong>{strategy.repair_cost_total}</strong>
                            {bestCost && <Pill text="代价最低" tone="ok" />}
                          </span>
                          <span>完工 {strategy.makespan_slots ?? '—'} 槽 · 扰动 {strategy.disruption ?? '—'}</span>
                          <span>调整 {strategy.chosen.length} 项 · 位移 {strategy.changed_tasks} 任务</span>
                          <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <Pill
                              text={strategy.proven_optimal ? '已证明最优' : '可行（未证明）'}
                              tone={strategy.proven_optimal ? 'ok' : 'warn'}
                            />
                            <Pill
                              text={strategy.validation?.valid ? '独立验证通过' : '验证未通过'}
                              tone={strategy.validation?.valid ? 'ok' : 'danger'}
                            />
                          </span>
                          <button
                            className="om-btn om-btn-primary"
                            style={{ fontSize: '0.78rem', padding: '5px 10px', marginTop: 2 }}
                            onClick={() => void proposeRepair(key)}
                            disabled={repairBusy !== null}
                          >
                            按此策略登记候选
                          </button>
                        </div>
                      ) : (
                        <Note tone="danger">
                          <Icon name="alert" size={16} />
                          <span>{strategy.messages.join(' ') || '该授权范围内无可行修复'}</span>
                        </Note>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
          {repairError && (
            <Note tone="danger">
              <Icon name="alert" size={18} />
              <span>{repairError}</span>
            </Note>
          )}
          {repair && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Pill
                  text={`状态 ${repair.result.status}`}
                  tone={repair.result.status === 'OPTIMAL' ? 'ok' : repair.result.status === 'NO_FEASIBLE_REPAIR' ? 'danger' : 'warn'}
                />
                <Pill text={`修复代价 ${repair.result.repair_cost_total}`} tone="muted" />
                {repair.result.status === 'OPTIMAL' && <Pill text="三阶段证明" tone="ok" />}
              </div>
              {repair.result.chosen.length > 0 && (
                <table className="om-table">
                  <thead>
                    <tr><th>调整项</th><th>从</th><th>到</th><th>代价</th></tr>
                  </thead>
                  <tbody>
                    {repair.result.chosen.map((c) => (
                      <tr key={c.item_id}>
                        <td>
                          {chosenLabel(c, snapshot.instance)}
                          <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{c.item_id}</div>
                        </td>
                        <td>{c.from_value}</td>
                        <td>{c.to_value}</td>
                        <td>{c.cost}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {repair.comparison.some((row) => row.machine_changed || row.start_changed) && (
                <table className="om-table">
                  <thead>
                    <tr><th>任务</th><th>原计划</th><th>修复候选</th><th>变化</th></tr>
                  </thead>
                  <tbody>
                    {repair.comparison
                      .filter((row) => row.machine_changed || row.start_changed)
                      .map((row) => (
                        <tr key={row.task_id}>
                          <td>{row.task_id}</td>
                          <td>{row.original ? `槽 ${row.original.start_slot}–${row.original.end_slot} @ ${row.original.machine_id}` : '—'}</td>
                          <td>{row.final ? `槽 ${row.final.start_slot}–${row.final.end_slot} @ ${row.final.machine_id}` : '—'}</td>
                          <td>{[row.machine_changed && '改派', row.start_changed && '移位'].filter(Boolean).join(' + ') || '—'}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}
              {!repair.result.solution_valid && (
                <Note tone="warn">
                  <Icon name="alert" size={18} />
                  <span>{repair.result.messages.join(' ') || '该授权范围内无可行修复；请调整候选或人工处置。'}</span>
                </Note>
              )}
              {repair.result.solution_valid && !snapshot.workflow?.versions.some((v) => v.origin === 'repair' && v.status === 'CANDIDATE') && (
                <button className="om-btn om-btn-primary" onClick={confirmRepair} disabled={repairBusy !== null}>
                  {repairBusy === 'confirm' ? <Spinner /> : <Icon name="check" size={15} />}
                  登记为待批准候选（V{nextVersion}，不改变当前计划）
                </button>
              )}
              {snapshot.workflow?.versions.some((v) => v.origin === 'repair' && v.status === 'CANDIDATE') && (
                <Note tone="ok">
                  <Icon name="check" size={18} />
                  <span>修复候选已登记为待批准版本；请在「科研工作台 / 动态调度」审批通过后才会成为当前计划。</span>
                </Note>
              )}
            </div>
          )}
        </section>

      <div className="grid grid-cols-2 gap-5" style={{ alignItems: 'start' }}>
        {/* ---- 冲突诊断 ---- */}
        <section className="om-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <h2 style={cardTitle}>不可行冲突诊断</h2>
            <button className="om-btn om-btn-primary" onClick={runDiagnose} disabled={busy !== null}>
              {busy === 'diagnose' ? <Spinner /> : <Icon name="search" size={15} />}
              运行诊断
            </button>
          </div>
          {!diagnosis && (
            <Note>
              <Icon name="alert" size={18} />
              <span>实例不可行时，这里会给出经过验证的充分冲突条件集与最小放宽方向。</span>
            </Note>
          )}
          {diagnosis && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Pill text={`状态 ${diagnosis.status}`} tone={diagnosis.status === 'INFEASIBLE' ? 'danger' : 'ok'} />
                <Pill
                  text={
                    diagnosis.conflict_label === 'VERIFIED_SUFFICIENT_CONFLICT_SET'
                      ? '已验证充分冲突集'
                      : diagnosis.conflict_label === 'CANDIDATE_CONFLICT_CONDITIONS'
                        ? '候选冲突条件'
                        : '未发现冲突'
                  }
                  tone={diagnosis.conflict_label === 'NONE' ? 'muted' : 'warn'}
                />
              </div>
              {diagnosis.conflict_condition_ids.length > 0 && (
                <div>
                  <div style={subLabel}>冲突条件</div>
                  <ul style={listStyle}>
                    {diagnosis.conditions
                      .filter((condition) => diagnosis.conflict_condition_ids.includes(condition.condition_id))
                      .map((condition) => (
                        <li key={condition.condition_id}>
                          <code style={codeStyle}>{condition.condition_id}</code> · {condition.summary}
                        </li>
                      ))}
                  </ul>
                </div>
              )}
              {diagnosis.affected_task_ids.length > 0 && (
                <div>
                  <div style={subLabel}>受影响任务</div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {diagnosis.affected_task_ids.map((taskId) => (
                      <Pill key={taskId} text={taskId} />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* ---- 反事实 ---- */}
        <section className="om-card">
          <h2 style={cardTitle}>单变量反事实比较</h2>
          <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
            {(
              [
                ['change_deadline', '调整硬截止'],
                ['extend_availability', '延长可用窗口'],
                ['downtime', '加入停机区间'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                className={`om-choice ${kind === value ? 'selected' : ''}`}
                style={{ width: 'auto', padding: '7px 14px' }}
                onClick={() => setKind(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {kind === 'change_deadline' ? (
              <div style={{ width: 160 }}>
                <label className="om-label" htmlFor="cf-task">任务</label>
                <select id="cf-task" className="om-select" value={taskId} onChange={(event) => setTaskId(event.target.value)}>
                  {snapshot.instance.tasks.map((task) => (
                    <option key={task.task_id} value={task.task_id}>{task.task_id}</option>
                  ))}
                </select>
              </div>
            ) : (
              <div style={{ width: 160 }}>
                <label className="om-label" htmlFor="cf-machine">设备</label>
                <select id="cf-machine" className="om-select" value={machineId} onChange={(event) => setMachineId(event.target.value)}>
                  {snapshot.instance.machines.map((machine) => (
                    <option key={machine.machine_id} value={machine.machine_id}>{machine.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div style={{ width: 130 }}>
              <label className="om-label" htmlFor="cf-a">{kind === 'change_deadline' ? '新截止槽' : '开始槽'}</label>
              <input id="cf-a" className="om-input" type="number" min={0} value={slotA}
                onChange={(event) => setSlotA(Number(event.target.value))} />
            </div>
            {kind !== 'change_deadline' && (
              <div style={{ width: 130 }}>
                <label className="om-label" htmlFor="cf-b">结束槽</label>
                <input id="cf-b" className="om-input" type="number" min={0} value={slotB}
                  onChange={(event) => setSlotB(Number(event.target.value))} />
              </div>
            )}
            <button className="om-btn om-btn-primary" style={{ height: 42 }} onClick={runScenario} disabled={busy !== null}>
              {busy === 'scenario' ? <Spinner /> : <Icon name="chart" size={15} />}
              比较单一变化
            </button>
          </div>

          {scenario && (
            <div style={{ marginTop: 18 }}>
              {scenario.scenarios.map((comparison) => (
                <div key={comparison.change.scenario_id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Pill
                      text={`${comparison.result.status} · Makespan ${
                        comparison.result.makespan_slots ?? '—'
                      }（原 ${comparison.original_result.makespan_slots ?? '—'}）`}
                      tone={comparison.result.status === 'INFEASIBLE' ? 'danger' : 'ok'}
                    />
                    {comparison.makespan_change_slots !== null && (
                      <Pill
                        text={`ΔMakespan ${comparison.makespan_change_slots >= 0 ? '+' : ''}${comparison.makespan_change_slots} 槽`}
                        tone={comparison.makespan_change_slots > 0 ? 'warn' : 'ok'}
                      />
                    )}
                  </div>
                  <span style={{ fontSize: '0.82rem', color: 'var(--text-3)' }}>
                    成本等附加条件由用户显式提供；系统不推断财务收益或投资回报。
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {error && (
        <div style={{ marginTop: 18 }}>
          <Note tone="danger">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </Note>
        </div>
      )}
    </>
  )
}

const fieldLabel = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  fontSize: '0.78rem',
  color: 'var(--text-2)',
} as const

const cardTitle = {
  fontFamily: 'var(--font-display)',
  fontSize: '1.05rem',
  fontWeight: 600,
  margin: 0,
} as const

const subLabel = {
  fontSize: '0.78rem',
  color: 'var(--text-2)',
  fontWeight: 600,
  marginBottom: 6,
} as const

const listStyle = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
  fontSize: '0.85rem',
  color: 'var(--text-2)',
  display: 'flex',
  flexDirection: 'column',
  gap: 5,
} as const

const codeStyle = {
  fontFamily: 'Space Grotesk, monospace',
  fontSize: '0.78rem',
  background: 'rgba(148,163,184,0.1)',
  padding: '2px 7px',
  borderRadius: 6,
} as const
