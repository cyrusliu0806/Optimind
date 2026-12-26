import { useState } from 'react'

import type { Snapshot, ToolCallRecord } from '../lib/api'
import { api } from '../lib/api'
import { Icon } from '../lib/icons'
import { Note, PageHeader, Pill, Spinner } from '../components/ui'

const STATUS_TONE: Record<string, 'ok' | 'warn' | 'danger' | 'muted'> = {
  ok: 'ok',
  invalid_tool: 'danger',
  invalid_args: 'warn',
  error: 'danger',
  refused: 'warn',
}

const STATUS_LABEL: Record<string, string> = {
  ok: '成功',
  invalid_tool: '工具越权',
  invalid_args: '参数非法',
  error: '执行失败',
  refused: '已拒绝',
}

export function ResearchAgentPage({
  snapshot,
  onSnapshot,
  onNavigate,
}: {
  snapshot: Snapshot
  onSnapshot: (next: Snapshot) => void
  onNavigate: (page: string) => void
}) {
  const [goal, setGoal] = useState('分析仪器发生故障，帮我检查关键实验能否按时完成，并提出调整建议。')
  const [nowSlot, setNowSlot] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastRun, setLastRun] = useState<{
    run_id: string
    trace: { calls: ToolCallRecord[]; finish_summary: string; steps_used: number }
    candidate_version: number | null
  } | null>(null)

  const workflow = snapshot.workflow
  const events = snapshot.execution?.events?.length ?? 0
  const candidate = lastRun?.candidate_version
    ? workflow?.versions.find((v) => v.version === lastRun.candidate_version)
    : null

  async function run() {
    setBusy(true)
    setError(null)
    setLastRun(null)
    try {
      const response = (await api.agentResearch({
        goal,
        now_slot: nowSlot,
        max_steps: 8,
        max_model_calls: 12,
        max_time_seconds: 10,
        max_wall_seconds: 120,
      })) as Snapshot & {
        agent_run: {
          run_id: string
          trace: { calls: ToolCallRecord[]; finish_summary: string; steps_used: number }
          candidate_version: number | null
        }
      }
      setLastRun(response.agent_run)
      onSnapshot(response)
    } catch (err) {
      setError(String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function decide(kind: 'approve' | 'reject', version: number) {
    setBusy(true)
    setError(null)
    try {
      const revision = snapshot.workspace_revision
      onSnapshot(
        kind === 'approve'
          ? await api.workflowApprove(version, revision)
          : await api.workflowReject(version, revision),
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
        kicker="Research agent · tool orchestration"
        title="科研 Agent"
        subtitle="Agent 自主调用受控工具（查询/诊断/求解/验证/比对/证据），数值结论全部来自确定性核心；候选方案必须由你批准。"
        chips={
          <>
            {workflow && workflow.current_version ? (
              <Pill text={`当前有效计划 V${workflow.current_version}`} tone="ok" dot />
            ) : (
              <Pill text="尚未创建计划版本" tone="warn" />
            )}
            <Pill text={`执行事件 ${events} 条`} tone={events ? 'ok' : 'warn'} />
          </>
        }
      />

      {!workflow?.current_version && (
        <Note tone="warn">
          <Icon name="alert" size={18} />
          <span>
            Agent 基于已批准的计划谱系工作。请先到「智能排程」生成初始计划，再在「实验执行」页登记执行事件。
          </span>
        </Note>
      )}
      {workflow?.current_version && events === 0 && (
        <Note tone="warn">
          <Icon name="alert" size={18} />
          <span>
            尚无执行事件：Agent 不能凭口头描述虚构设备故障。请先到「实验执行」页记录真实事件。
          </span>
        </Note>
      )}

      {/* ---- A. 科研任务输入 ---- */}
      <section className="om-card" style={{ marginBottom: 20 }}>
        <label className="om-label" htmlFor="agent-goal">科研目标</label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          {['优化实验任务排程', '分析设备资源冲突', '调整现有执行计划'].map((quick) => (
            <button
              key={quick}
              className="om-choice"
              style={{ width: 'auto', padding: '5px 12px', fontSize: '0.8rem' }}
              onClick={() => setGoal(quick)}
              disabled={busy}
            >
              {quick}
            </button>
          ))}
        </div>
        <textarea
          id="agent-goal"
          className="om-textarea"
          value={goal}
          maxLength={500}
          onChange={(event) => setGoal(event.target.value)}
          disabled={busy}
        />
        <div style={{ display: 'flex', gap: 12, marginTop: 12, alignItems: 'flex-end' }}>
          <div style={{ width: 150 }}>
            <label className="om-label" htmlFor="agent-now">当前时间槽</label>
            <input id="agent-now" className="om-input" type="number" min={0} value={nowSlot}
              onChange={(event) => setNowSlot(Number(event.target.value))} disabled={busy} />
          </div>
          <button className="om-btn om-btn-primary" style={{ height: 42 }} onClick={run}
            disabled={busy || !workflow?.current_version || events === 0}>
            {busy ? <Spinner /> : <Icon name="send" size={16} />}
            {busy ? 'Agent 正在执行工具…' : '启动科研 Agent'}
          </button>
        </div>
      </section>

      {error && (
        <div style={{ marginBottom: 20 }}>
          <Note tone="danger">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </Note>
        </div>
      )}

      {/* ---- B. 执行过程时间线 ---- */}
      {lastRun && (
        <section className="om-card" style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <h2 style={cardTitle}>Agent 执行过程（真实工具调用）</h2>
            <div style={{ display: 'flex', gap: 8 }}>
              <Pill text={`run_id ${lastRun.run_id.slice(0, 8)}…`} />
              <Pill text={`${lastRun.trace.steps_used} 步`} />
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {lastRun.trace.calls.map((call) => (
              <div key={call.step} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: '0.84rem' }}>
                <span className="om-icon-chip" style={{ width: 26, height: 26, borderRadius: 8, flex: '0 0 auto' }}>
                  <Icon name="cpu" size={13} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <strong>{call.tool}</strong>
                    <Pill text={STATUS_LABEL[call.status] ?? call.status} tone={STATUS_TONE[call.status] ?? 'muted'} />
                    {call.seconds > 0 && <span style={{ color: 'var(--text-3)', fontSize: 11.5 }}>{call.seconds}s</span>}
                  </div>
                  {call.error && <div style={{ color: 'var(--red)', fontSize: 12 }}>{call.error}</div>}
                  {call.output_summary && (
                    <div style={{ color: 'var(--text-2)', fontSize: 12, wordBreak: 'break-all' }}>
                      {call.output_summary.slice(0, 220)}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
          {lastRun.trace.finish_summary && (
            <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, background: 'var(--accent-soft)', color: 'var(--accent)', fontSize: '0.86rem' }}>
              Agent 结论：{lastRun.trace.finish_summary}
            </div>
          )}
        </section>
      )}

      {/* ---- C+D. 候选方案与人工审批 ---- */}
      {candidate && candidate.status === 'CANDIDATE' && (
        <section className="om-clarify-card" style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <Icon name="gantt" size={17} />
            <strong style={{ fontSize: '0.95rem' }}>调整方案（待审批，版本 {candidate.version}）</strong>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <Pill text={`状态 ${candidate.status}`} tone="warn" />
            <Pill text={`Makespan ${candidate.makespan_slots ?? '—'} 槽`} />
            <Pill
              text={candidate.solution_valid ? '独立验证通过' : '未通过独立验证'}
              tone={candidate.solution_valid ? 'ok' : 'danger'}
            />
            <Pill text={`冻结任务 ${workflow?.frozen_entries ?? 0} 项`} />
          </div>
          <p style={{ margin: '0 0 12px', fontSize: '0.84rem', color: 'var(--text-2)' }}>
            {candidate.provenance?.agent_goal ? `Agent 目标：${candidate.provenance.agent_goal}` : ''}
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="om-btn om-btn-primary" onClick={() => decide('approve', candidate.version)} disabled={busy || !candidate.solution_valid}>
              {busy ? <Spinner /> : <Icon name="check" size={15} />}
              批准候选方案
            </button>
            <button className="om-btn om-btn-danger" onClick={() => decide('reject', candidate.version)} disabled={busy}>
              <Icon name="undo" size={15} /> 拒绝候选方案
            </button>
            <button className="om-btn" onClick={() => onNavigate('execution')} disabled={busy}>
              查看计划版本
            </button>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 8 }}>
            Agent 只能提出建议；只有你点击批准，候选才会成为有效计划。
          </div>
        </section>
      )}

      {/* ---- E. 运行历史（审计） ---- */}
      <section className="om-card">
        <h2 style={cardTitle}>Agent 运行历史（可审计）</h2>
        {!snapshot.agent_runs?.length && (
          <div style={{ fontSize: '0.85rem', color: 'var(--text-2)' }}>尚无运行记录。</div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {snapshot.agent_runs?.map((run) => (
            <div key={run.run_id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: '0.82rem' }}>
              <code style={codeStyle}>{run.run_id.slice(0, 8)}</code>
              <span style={{ color: 'var(--text)' }}>{run.goal.slice(0, 40)}</span>
              <Pill text={`V${run.candidate_version ?? '—'}`} tone={run.candidate_version ? 'ok' : 'muted'} />
              <Pill text={`${run.tools_used.length} 工具 · ${run.model_calls} 次模型调用`} />
            </div>
          ))}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 10 }}>
          Trace 含每一步的工具、状态与耗时；密钥与完整请求头永不记录。
        </div>
      </section>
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
  fontSize: '0.78rem',
  background: 'rgba(148,163,184,0.1)',
  padding: '2px 7px',
  borderRadius: 6,
} as const
