import { useMemo, useState } from 'react'

import type { Snapshot } from '../lib/api'
import { api } from '../lib/api'
import { Icon } from '../lib/icons'
import { Note, PageHeader, Pill } from '../components/ui'

const DEMOS = ['demo_small', 'demo_lab', 'demo_fault_repair', 'demo_infeasible', 'demo_infeasible_capacity']
const DEMO_NAMES: Record<string, string> = {
  demo_small: '合成实验室（小型）',
  demo_lab: '合成实验室（完整）',
  demo_infeasible: '示例 · 资源冲突项目',
  demo_infeasible_capacity: '示例 · 容量冲突项目',
  demo_fault_repair: '示例 · 故障修复演示（紧截止）',
}

export function DataPage({ snapshot, onSnapshot }: { snapshot: Snapshot; onSnapshot: (next: Snapshot) => void }) {
  const [importText, setImportText] = useState('')
  const [csvText, setCsvText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const { instance } = snapshot

  // ---- R3 P0-4C：规程等待窗口编辑（用户确认 + 来源必填；LLM 永不代填） ----
  const [pPred, setPPred] = useState('')
  const [pSucc, setPSucc] = useState('')
  const [pMin, setPMin] = useState(0)
  const [pMax, setPMax] = useState(4)
  const [pSource, setPSource] = useState('')
  const edges = useMemo(
    () =>
      instance.tasks.flatMap((task) =>
        task.predecessors.map((predecessor) => ({ predecessor, successor: task.task_id })),
      ),
    [instance.tasks],
  )

  async function addProtocolWindow() {
    setError(null)
    setNotice(null)
    const predecessor = pPred || edges[0]?.predecessor
    const successor = pSucc || edges[0]?.successor
    if (!predecessor || !successor) {
      setError('当前实例没有先后序工序对，无法添加规程窗口。')
      return
    }
    if (!pSource.trim()) {
      setError('规程来源必填：请填写该窗口的依据（如实验规程编号或负责人确认）。')
      return
    }
    if (pMax < pMin) {
      setError('最长等待不能小于最短等待。')
      return
    }
    const next = {
      ...instance,
      protocol_dependencies: [
        ...(instance.protocol_dependencies ?? []).map((p) => ({ ...p })),
        {
          predecessor_id: predecessor,
          successor_id: successor,
          min_lag_slots: pMin,
          max_lag_slots: pMax,
          source_reference: pSource.trim(),
        },
      ],
    }
    try {
      onSnapshot(await api.importInstance(next))
      setNotice(
        `规程窗口已由你确认并记录来源（${predecessor} → ${successor}）；所有派生结果已失效，请重新求解。`,
      )
      setPSource('')
    } catch (err) {
      setError(String((err as Error).message))
    }
  }

  // ---- R3 P0-4B：中文实验模板 + CSV 兼容导入（纯文本解析，不执行公式/宏） ----
  function loadTemplate(which: 'pcr' | 'titration') {
    const templates = {
      pcr: {
        instance_id: 'template-pcr-zh',
        horizon_slots: 24,
        slot_minutes: 30,
        machines: [
          { machine_id: 'pcr-1', name: 'PCR 仪 1', available_windows: [{ start_slot: 0, end_slot: 24 }], supported_task_types: ['扩增'] },
          { machine_id: 'gel-1', name: '凝胶成像 1', available_windows: [{ start_slot: 0, end_slot: 24 }], supported_task_types: ['检测'] },
          { machine_id: 'prep-1', name: '样品前处理台', available_windows: [{ start_slot: 0, end_slot: 24 }], supported_task_types: ['前处理'] },
        ],
        tasks: [
          { task_id: '前处理', name: '样品前处理', task_type: '前处理', duration_slots: 2, eligible_machine_ids: ['prep-1'] },
          { task_id: '扩增', name: 'PCR 扩增', task_type: '扩增', duration_slots: 4, eligible_machine_ids: ['pcr-1'], predecessors: ['前处理'] },
          { task_id: '检测', name: '凝胶检测', task_type: '检测', duration_slots: 2, eligible_machine_ids: ['gel-1'], predecessors: ['扩增'], deadline_slot: 9 },
        ],
        protocol_dependencies: [
          { predecessor_id: '前处理', successor_id: '扩增', min_lag_slots: 0, max_lag_slots: 2, source_reference: '模板示例：扩增建议在处理完成后 1 小时内开始（演示数据）' },
        ],
        metadata: { template: 'PCR 流程模板（合成示例，非真实 SOP）' },
      },
      titration: {
        instance_id: 'template-titration-zh',
        horizon_slots: 20,
        slot_minutes: 30,
        machines: [
          { machine_id: 'titr-1', name: '滴定仪 1', available_windows: [{ start_slot: 0, end_slot: 20 }], supported_task_types: ['滴定'] },
          { machine_id: 'spec-1', name: '光谱仪 1', available_windows: [{ start_slot: 0, end_slot: 20 }], supported_task_types: ['光谱'] },
        ],
        tasks: [
          { task_id: '配液', name: '标准液配制', task_type: '滴定', duration_slots: 2, eligible_machine_ids: ['titr-1'] },
          { task_id: '滴定', name: '滴定测定', task_type: '滴定', duration_slots: 3, eligible_machine_ids: ['titr-1'], predecessors: ['配液'] },
          { task_id: '光谱', name: '光谱复核', task_type: '光谱', duration_slots: 2, eligible_machine_ids: ['spec-1'], predecessors: ['滴定'] },
        ],
        protocol_dependencies: [],
        metadata: { template: '滴定流程模板（合成示例，非真实 SOP）' },
      },
    }
    setImportText(JSON.stringify(templates[which], null, 2))
    setNotice('模板已填入导入框：请检查后点击「校验并替换当前实例」。')
  }

  function importCsv() {
    setError(null)
    setNotice(null)
    // 纯文本 CSV 解析：表头 task_id,name,task_type,duration_slots,eligible_machine_ids,predecessors,deadline_slot
    // 单元格中的 =、+、@ 等一律按字面数据处理，绝不执行。
    const lines = csvText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
    if (lines.length < 2) {
      setError('CSV 至少需要表头和一行任务。')
      return
    }
    const header = lines[0].split(',').map((cell) => cell.trim())
    const required = ['task_id', 'name', 'task_type', 'duration_slots', 'eligible_machine_ids']
    if (!required.every((column) => header.includes(column))) {
      setError(`CSV 缺少必需列：${required.join(', ')}`)
      return
    }
    const columnIndex = (name: string) => header.indexOf(name)
    const tasks = lines.slice(1).map((line) => {
      const cells = line.split(',').map((cell) => cell.trim())
      const task: Record<string, unknown> = {
        task_id: cells[columnIndex('task_id')],
        name: cells[columnIndex('name')] || cells[columnIndex('task_id')],
        task_type: cells[columnIndex('task_type')],
        duration_slots: Number.parseInt(cells[columnIndex('duration_slots')], 10),
        eligible_machine_ids: (cells[columnIndex('eligible_machine_ids')] || '')
          .split(';')
          .map((m) => m.trim())
          .filter(Boolean),
      }
      const predecessors = columnIndex('predecessors')
      if (predecessors >= 0 && cells[predecessors]) {
        task.predecessors = cells[predecessors].split(';').map((p) => p.trim()).filter(Boolean)
      }
      const deadline = columnIndex('deadline_slot')
      if (deadline >= 0 && cells[deadline]) {
        const value = Number.parseInt(cells[deadline], 10)
        if (Number.isFinite(value)) task.deadline_slot = value
      }
      return task
    })
    // 设备从实例沿用：任务引用的设备必须已存在，否则严格校验会拒绝并给出原因。
    setImportText(
      JSON.stringify(
        {
          instance_id: `csv-import-${new Date().toISOString().slice(0, 10)}`,
          horizon_slots: instance.horizon_slots,
          slot_minutes: instance.slot_minutes,
          machines: instance.machines,
          tasks,
          protocol_dependencies: instance.protocol_dependencies ?? [],
        },
        null,
        2,
      ),
    )
    setNotice('CSV 已解析为任务草稿并填入导入框；设备沿用当前实例，请检查后点击导入。')
  }

  async function loadDemo(name: string) {
    setError(null)
    setNotice(null)
    try {
      onSnapshot(await api.demo(name))
      setNotice(`已加载示例项目 · ${DEMO_NAMES[name] ?? name}，所有派生结果已失效。`)
    } catch (err) {
      setError(String((err as Error).message))
    }
  }

  async function importJson() {
    setError(null)
    setNotice(null)
    try {
      const parsed = JSON.parse(importText)
      onSnapshot(await api.importInstance(parsed))
      setNotice('JSON 实例已通过严格校验并替换当前数据；所有派生结果已失效。')
      setImportText('')
    } catch (err) {
      setError(String((err as Error).message))
    }
  }

  async function reset() {
    onSnapshot(await api.reset())
    setNotice('演示会话已重置。')
    setError(null)
  }

  return (
    <>
      <PageHeader
        kicker="Strict input pipeline"
        title="任务与设备管理"
        subtitle="所有修改都经过 Pydantic 严格校验；替换实例会让全部求解证明即时失效。"
        chips={
          <>
            <Pill text={snapshot.instance_source.replace("Synthetic Demo · ", "示例项目 · ").replace("空白项目", "空白项目（未录入任务）")} dot />
            <Pill text={`版本 v${snapshot.editor_version}`} />
          </>
        }
      />

      <div className="grid grid-cols-[1fr_360px] gap-5" style={{ alignItems: 'start' }}>
        <section className="om-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)' }}>
            <strong>任务清单 · {instance.tasks.length} 项</strong>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="om-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>名称</th>
                  <th>类型</th>
                  <th style={{ textAlign: 'right' }}>工期</th>
                  <th>允许设备</th>
                  <th>前序</th>
                  <th style={{ textAlign: 'right' }}>最早开始</th>
                  <th style={{ textAlign: 'right' }}>硬截止</th>
                </tr>
              </thead>
              <tbody>
                {instance.tasks.map((task) => (
                  <tr key={task.task_id}>
                    <td style={{ fontWeight: 600 }}>{task.task_id}</td>
                    <td>{task.name}</td>
                    <td>{task.task_type}</td>
                    <td style={{ textAlign: 'right' }}>{task.duration_slots}</td>
                    <td>{task.eligible_machine_ids.join(', ')}</td>
                    <td>{task.predecessors.length ? task.predecessors.join(', ') : '—'}</td>
                    <td style={{ textAlign: 'right' }}>{task.release_slot}</td>
                    <td style={{ textAlign: 'right' }}>{task.deadline_slot ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ padding: '16px 20px', borderTop: '1px solid var(--border)' }}>
            <strong>设备 · {instance.machines.length} 台</strong>
          </div>
          <table className="om-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>名称</th>
                <th>支持类型</th>
                <th>可用窗口</th>
              </tr>
            </thead>
            <tbody>
              {instance.machines.map((machine) => (
                <tr key={machine.machine_id}>
                  <td style={{ fontWeight: 600 }}>{machine.machine_id}</td>
                  <td>{machine.name}</td>
                  <td>{machine.supported_task_types.join(', ')}</td>
                  <td>
                    {machine.available_windows
                      .map((window) => `${window.start_slot}–${window.end_slot}`)
                      .join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {instance.protocol_dependencies && instance.protocol_dependencies.length > 0 && (
            <section className="om-card">
              <h2 style={sideTitle}>
                <Icon name="branch" size={16} /> 实验规程等待窗口
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {instance.protocol_dependencies.map((p, i) => (
                  <div key={i} style={{ fontSize: 12.5, lineHeight: 1.6 }}>
                    <strong>
                      {p.predecessor_id} → {p.successor_id}
                    </strong>
                    ：等待 {p.min_lag_slots}
                    {p.max_lag_slots !== null ? `–${p.max_lag_slots}` : ' 以上'} 槽
                    {p.source_reference ? `（来源：${p.source_reference}）` : ''}
                  </div>
                ))}
              </div>
              <p style={{ fontSize: 12, color: 'var(--muted, #64748b)', marginTop: 8, lineHeight: 1.6 }}>
                等待窗口来自实验规程或经确认的输入；求解、独立验证与故障重排都会执行它，系统不会自动放宽。
              </p>
              <div style={{ borderTop: '1px solid var(--border)', marginTop: 10, paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 600 }}>添加等待窗口（需要你确认）</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <label style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 3 }}>
                    前序 → 后续
                    <select
                      className="om-input"
                      value={pPred ? `${pPred}|${pSucc}` : edges[0] ? `${edges[0].predecessor}|${edges[0].successor}` : ''}
                      onChange={(e) => {
                        const [a, b] = e.target.value.split('|')
                        setPPred(a)
                        setPSucc(b)
                      }}
                    >
                      {edges.map((edge) => (
                        <option key={`${edge.predecessor}->${edge.successor}`} value={`${edge.predecessor}|${edge.successor}`}>
                          {edge.predecessor} → {edge.successor}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 3 }}>
                    最短 / 最长等待（槽）
                    <div style={{ display: 'flex', gap: 4 }}>
                      <input
                        className="om-input"
                        type="number"
                        min={0}
                        value={pMin}
                        onChange={(e) => setPMin(Number.parseInt(e.target.value, 10) || 0)}
                      />
                      <input
                        className="om-input"
                        type="number"
                        min={0}
                        value={pMax}
                        onChange={(e) => setPMax(Number.parseInt(e.target.value, 10) || 0)}
                      />
                    </div>
                  </label>
                </div>
                <label style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  规程来源（必填）
                  <input
                    className="om-input"
                    value={pSource}
                    onChange={(e) => setPSource(e.target.value)}
                    placeholder="如：实验规程 v2 §4.2 / 负责人口头确认"
                  />
                </label>
                <button className="om-btn" onClick={addProtocolWindow} disabled={!edges.length}>
                  <Icon name="check" size={14} /> 确认添加（将重置派生结果）
                </button>
              </div>
            </section>
          )}
          <section className="om-card">
            <h2 style={sideTitle}>
              <Icon name="server" size={16} /> 内置示例
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {DEMOS.map((name) => (
                <button
                  key={name}
                  className={`om-choice ${snapshot.instance_source.endsWith(name) ? 'selected' : ''}`}
                  onClick={() => loadDemo(name)}
                >
                  <Icon name="branch" size={15} />
                  {name}
                </button>
              ))}
            </div>
            <button className="om-btn" style={{ marginTop: 12, width: '100%' }} onClick={reset}>
              <Icon name="refresh" size={15} /> 重置演示会话
            </button>
          </section>

          <section className="om-card">
            <h2 style={sideTitle}>
              <Icon name="download" size={16} /> 导入实例 JSON
            </h2>
            <textarea
              className="om-textarea"
              style={{ minHeight: 140, fontFamily: 'Space Grotesk, monospace', fontSize: 12.5 }}
              placeholder='粘贴 SchedulingInstance JSON…'
              value={importText}
              onChange={(event) => setImportText(event.target.value)}
            />
            <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
              <button className="om-btn" style={{ flex: 1 }} onClick={() => loadTemplate('pcr')}>
                <Icon name="branch" size={14} /> PCR 流程模板
              </button>
              <button className="om-btn" style={{ flex: 1 }} onClick={() => loadTemplate('titration')}>
                <Icon name="branch" size={14} /> 滴定流程模板
              </button>
            </div>
            <details style={{ marginTop: 8 }}>
              <summary style={{ fontSize: 12, cursor: 'pointer', color: 'var(--text-2)' }}>
                CSV 任务导入（纯文本解析；公式按字面数据处理，绝不执行）
              </summary>
              <textarea
                className="om-textarea"
                style={{ minHeight: 90, fontFamily: 'Space Grotesk, monospace', fontSize: 12, marginTop: 6 }}
                placeholder={'task_id,name,task_type,duration_slots,eligible_machine_ids,predecessors,deadline_slot\n样本,样品制备,前处理,2,prep-1,,\n测试,仪器测试,检测,2,prep-1;gel-1,样本,12'}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
              />
              <button className="om-btn" style={{ marginTop: 6, width: '100%' }} disabled={!csvText.trim()} onClick={importCsv}>
                解析 CSV 并填入导入框
              </button>
            </details>
            <button
              className="om-btn om-btn-primary"
              style={{ marginTop: 10, width: '100%' }}
              disabled={!importText.trim()}
              onClick={importJson}
            >
              校验并替换当前实例
            </button>
            <button
              className="om-btn"
              style={{ marginTop: 8, width: '100%' }}
              onClick={() => {
                const blob = JSON.stringify(instance, null, 2)
                const url = URL.createObjectURL(new Blob([blob], { type: 'application/json' }))
                const anchor = document.createElement('a')
                anchor.href = url
                anchor.download = `${instance.instance_id}.json`
                anchor.click()
                URL.revokeObjectURL(url)
              }}
            >
              导出当前实例
            </button>
          </section>

          {notice && (
            <Note tone="ok">
              <Icon name="check" size={18} />
              <span>{notice}</span>
            </Note>
          )}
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

const sideTitle = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  fontFamily: 'var(--font-display)',
  fontSize: '0.95rem',
  fontWeight: 600,
  margin: '0 0 12px',
} as const
