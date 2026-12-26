import { useEffect, useRef, useState } from 'react'

import type { Snapshot } from '../lib/api'
import { FIELD_LABELS, api, solveView } from '../lib/api'
import { Icon } from '../lib/icons'
import { Note, PageHeader, Pill, Spinner } from '../components/ui'

interface ThreadMessage {
  role: 'user' | 'system'
  text: string
  tone?: 'muted' | 'ok' | 'warn' | 'danger'
  meta?: string
}

const OUTCOME_STORY: Record<string, { tone: ThreadMessage['tone']; lead: string }> = {
  PARSED: { tone: 'ok', lead: '修改草案已准备好，请核对前后差异；任务尚未修改。' },
  NEEDS_CLARIFICATION: { tone: 'warn', lead: '需求还需要补充，请明确信息后再解析。' },
  INPUT_INVALID: { tone: 'danger', lead: '这条要求暂时无法安全应用，请核对任务ID、数值和约束属性。' },
  SERVICE_ERROR: { tone: 'danger', lead: '模型服务未返回可用草案，请检查配置或稍后重试。' },
}

const SERVICE_ERRORS: [string, string][] = [
  ['AUTH', '模型服务拒绝访问：请检查 API Key、模型名称及使用权限。'],
  ['TIMEOUT', '模型响应超时，请稍后主动重试；没有修改任务。'],
  ['NETWORK', '无法连接模型服务，请检查网络和服务地址。'],
  ['RATE_LIMIT', '模型服务暂时限流，请稍后主动重试。'],
]

const CLARIFY_CHOICES = [
  { key: 'duration', label: (slots: number) => `工期改为 ${slots} 个时间槽` },
  { key: 'release', label: (slots: number) => `最早从时间槽 ${slots} 开始` },
  { key: 'deadline', label: (slots: number) => `最晚在时间槽 ${slots} 结束` },
]

export function AgentPage({
  snapshot,
  onSnapshot,
  onNavigate,
  initialRequest,
  onRequestConsumed,
}: {
  snapshot: Snapshot
  onSnapshot: (next: Snapshot) => void
  onNavigate: (page: string) => void
  initialRequest?: string | null
  onRequestConsumed?: () => void
}) {
  const [enabled, setEnabled] = useState(false)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState<'parse' | 'confirm' | 'solve' | 'voice' | null>(null)
  const [thread, setThread] = useState<ThreadMessage[]>([])
  const [choice, setChoice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const threadEnd = useRef<HTMLDivElement>(null)

  const { provider, agent } = snapshot
  const clarification = agent.clarification
  const pending = agent.pending
  const solve = snapshot.results.effective ?? snapshot.results.solve
  const view = solveView(solve)

  useEffect(() => {
    threadEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [thread, pending])

  // 着陆页带入的需求：只填充输入框并说明，绝不自动调用模型（须显式启用并点击解析）。
  const consumedRequest = useRef<string | null>(null)
  useEffect(() => {
    if (initialRequest && consumedRequest.current !== initialRequest) {
      consumedRequest.current = initialRequest
      setInput(initialRequest)
      push({
        role: 'system',
        text: '已带入你输入的需求。默认不自动发送；请勾选启用外部模型并点击「解析草案」后执行。',
        tone: 'muted',
      })
      onRequestConsumed?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRequest])

  function push(message: ThreadMessage) {
    setThread((current) => [...current, message])
  }

  function storyFor(status: string, messages: string[]): ThreadMessage {
    const story = OUTCOME_STORY[status] ?? OUTCOME_STORY.INPUT_INVALID
    let text = story.lead
    if (status === 'SERVICE_ERROR') {
      const hit = SERVICE_ERRORS.find(([code]) => messages.some((m) => m.includes(code)))
      if (hit) text = hit[1]
    }
    return { role: 'system', text, tone: story.tone }
  }

  async function runParse(text: string) {
    if (!text.trim()) return
    push({ role: 'user', text })
    setBusy('parse')
    setError(null)
    try {
      const next = await api.parse(text, enabled)
      onSnapshot(next)
      const nextOutcome = next.agent.outcome
      if (next.agent.clarification) {
        push({
          role: 'system',
          text: `本地澄清：任务 ${next.agent.clarification.task_id} 的「${next.agent.clarification.slots}」可以指不同的时间属性。请选择你的本意（尚未调用模型，也未修改任务）。`,
          tone: 'warn',
        })
      } else if (nextOutcome) {
        const story = storyFor(nextOutcome.status, nextOutcome.messages)
        push({
          ...story,
          meta: `${nextOutcome.status} · 来源 ${nextOutcome.provider} · ${nextOutcome.total_seconds.toFixed(3)}s`,
        })
        if (
          (nextOutcome.status === 'INPUT_INVALID' ||
            nextOutcome.status === 'NEEDS_CLARIFICATION') &&
          nextOutcome.messages.length
        ) {
          push({ role: 'system', text: nextOutcome.messages.join('\n'), tone: 'muted' })
        }
        if (next.privacy_kinds.length) {
          push({
            role: 'system',
            text: `隐私提示：输入中的 ${next.privacy_kinds.join('、')} 类敏感信息已在发送前做类型化脱敏（替换为占位符），才进入模型请求与工作区存储。`,
            tone: 'warn',
          })
        }
      }
      setInput('')
    } catch (err) {
      setError(String((err as Error).message))
    } finally {
      setBusy(null)
    }
  }

  async function confirmClarify(attribute: string) {
    if (!clarification) return
    setChoice(attribute)
    const resolved = CLARIFY_CHOICES.find((c) => c.key === attribute)!
    const resolvedText = `任务 ${clarification.task_id} ${
      attribute === 'duration'
        ? `工期改为 ${clarification.slots} 个时间槽`
        : attribute === 'release'
          ? `最早从时间槽 ${clarification.slots} 开始`
          : `最晚在时间槽 ${clarification.slots} 结束`
    }。`
    setBusy('parse')
    setError(null)
    try {
      const next = await api.clarifyConfirm(attribute, resolvedText, enabled)
      onSnapshot(next)
      push({ role: 'user', text: resolved.label(clarification.slots) })
      const nextOutcome = next.agent.outcome
      if (nextOutcome) {
        push({
          ...storyFor(nextOutcome.status, nextOutcome.messages),
          meta: `${nextOutcome.status} · ${nextOutcome.total_seconds.toFixed(3)}s`,
        })
      }
      setChoice(null)
    } catch (err) {
      setError(String((err as Error).message))
      setChoice(null)
    } finally {
      setBusy(null)
    }
  }

  async function cancelClarify() {
    const next = await api.clarifyCancel()
    onSnapshot(next)
    push({ role: 'system', text: '已取消澄清；没有调用模型，也没有修改任务。', tone: 'muted' })
  }

  async function confirmBatch() {
    if (!pending) return
    setBusy('confirm')
    setError(null)
    try {
      const next = await api.confirm(pending.batch_id)
      onSnapshot(next)
      push({
        role: 'system',
        text: '整批修改已确认并应用；旧结果已失效，请重新执行排程。',
        tone: 'ok',
      })
    } catch (err) {
      setError(String((err as Error).message))
    } finally {
      setBusy(null)
    }
  }

  async function cancelBatch() {
    const next = await api.cancelDraft()
    onSnapshot(next)
    push({ role: 'system', text: '草案已整体取消；没有任务被修改。', tone: 'muted' })
  }

  async function undoBatch() {
    if (!agent.undo_batch_id) return
    setBusy('confirm')
    setError(null)
    try {
      const next = await api.undo(agent.undo_batch_id)
      onSnapshot(next)
      push({ role: 'system', text: '已撤销最近一次确认修改，输入数据已恢复；证明不会自动恢复。', tone: 'ok' })
    } catch (err) {
      setError(String((err as Error).message))
    } finally {
      setBusy(null)
    }
  }

  async function solveConfirmed() {
    setBusy('solve')
    setError(null)
    try {
      const next = await api.solve(5)
      onSnapshot(next)
      const result = next.results.solve
      if (result) {
        push({
          role: 'system',
          text: `${solveView(result).headline}：Makespan ${result.makespan_slots ?? '—'} 槽，独立验证${
            result.solution_valid ? '通过' : '未通过'
          }。`,
          tone: result.proven_optimal ? 'ok' : 'warn',
        })
      }
    } catch (err) {
      setError(String((err as Error).message))
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <PageHeader
        kicker="Verifiable constraint agent"
        title="自然语言约束助手"
        subtitle="先生成草案、核对前后差异，再整体确认；AI 不生成排程或最优性证明。"
        chips={
          <>
            {provider.ready ? (
              <Pill text={`模型 ${provider.model ?? ''}`} dot />
            ) : (
              <Pill text="模型服务未配置" tone="warn" />
            )}
            <Pill text={`实例版本 v${snapshot.editor_version}`} />
          </>
        }
      />

      <div className="grid grid-cols-[1fr_320px] gap-5" style={{ alignItems: 'start' }}>
        {/* ---- 对话与草案 ---- */}
        <section className="om-card" style={{ minHeight: 420, display: 'flex', flexDirection: 'column' }}>
          <div className="om-thread" style={{ flex: 1 }}>
            {thread.length === 0 && (
              <Note>
                <Icon name="brain" size={18} />
                <span>
                  试试：任务 t3 最晚时间槽8结束；任务 t4 工期90分钟。支持硬截止、最早开始、工期、
                  依赖、允许设备与停机区间。
                </span>
              </Note>
            )}
            {thread.map((message, index) => (
              <div key={index} className={`om-msg om-msg-${message.role}`}>
                {message.text}
                {message.meta && (
                  <div style={{ marginTop: 6, fontSize: 11.5, color: 'var(--text-3)', fontFamily: 'Space Grotesk' }}>
                    {message.meta}
                  </div>
                )}
              </div>
            ))}

            {/* 澄清卡片 */}
            {clarification && (
              <div className="om-clarify-card" style={{ alignSelf: 'flex-start', maxWidth: '92%' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <Icon name="alert" size={17} />
                  <strong style={{ fontSize: '0.95rem' }}>补充一下需求</strong>
                  <Pill text="本地澄清 · 未调用模型" />
                </div>
                <p style={{ margin: '0 0 12px', fontSize: '0.87rem', color: 'var(--text-2)' }}>
                  你希望修改任务 {clarification.task_id} 的哪项时间约束？
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {CLARIFY_CHOICES.map((option) => (
                    <button
                      key={option.key}
                      className={`om-choice ${choice === option.key ? 'selected' : ''}`}
                      disabled={busy !== null}
                      onClick={() => confirmClarify(option.key)}
                    >
                      {option.key === 'duration' && <Icon name="clock" size={16} />}
                      {option.key === 'release' && <Icon name="activity" size={16} />}
                      {option.key === 'deadline' && <Icon name="gantt" size={16} />}
                      {option.label(clarification.slots)}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
                  <button className="om-btn" onClick={cancelClarify} disabled={busy !== null}>
                    取消澄清
                  </button>
                </div>
              </div>
            )}

            {/* 草案差异 */}
            {pending && (
              <div className="om-card" style={{ alignSelf: 'stretch', padding: 0, overflow: 'hidden' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '14px 18px',
                    borderBottom: '1px solid var(--border)',
                  }}
                >
                  <strong style={{ fontSize: '0.95rem' }}>待确认草案 · {pending.differences.length} 项修改</strong>
                  <Pill text="尚未修改任何任务" tone="warn" />
                </div>
                {pending.differences.map((diff, index) => (
                  <div className="om-diff-row" key={index}>
                    <span style={{ color: 'var(--text)', fontWeight: 600 }}>{diff.target_id}</span>
                    <span style={{ color: 'var(--text-2)' }}>{FIELD_LABELS[diff.field] ?? diff.field}</span>
                    <span className="om-diff-old">{diff.before_json}</span>
                    <span className="om-diff-new">{diff.after_json}</span>
                  </div>
                ))}
                <div
                  style={{
                    display: 'flex',
                    gap: 10,
                    alignItems: 'center',
                    padding: '14px 18px',
                  }}
                >
                  <button className="om-btn om-btn-primary" onClick={confirmBatch} disabled={busy !== null}>
                    {busy === 'confirm' ? <Spinner /> : <Icon name="check" size={16} />}
                    确认整批修改
                  </button>
                  <button className="om-btn om-btn-danger" onClick={cancelBatch} disabled={busy !== null}>
                    整体取消草案
                  </button>
                  <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                    格式合法不代表 AI 语义理解正确。
                  </span>
                </div>
              </div>
            )}

            {error && (
              <Note tone="danger">
                <Icon name="alert" size={18} />
                <span>{error}</span>
              </Note>
            )}
            <div ref={threadEnd} />
          </div>

          {/* ---- 输入区 ---- */}
          <div style={{ marginTop: 18 }}>
            <label className="om-check" style={{ marginBottom: 12 }} data-checked={enabled}>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(event) => setEnabled(event.target.checked)}
              />
              <span>
                启用外部模型，并同意发送最小上下文（输入原文、任务/设备 ID、任务类型和规划范围）。
                设备名称、任务名称、metadata 和原排程不发送。
              </span>
            </label>
            <div style={{ display: 'flex', gap: 10 }}>
              <textarea
                className="om-textarea"
                style={{ minHeight: 64 }}
                maxLength={5000}
                value={input}
                placeholder={provider.ready ? '输入中文约束修改要求…' : '模型服务未配置；手动 JSON/CSV 仍可在「任务与设备」页使用。'}
                onChange={(event) => setInput(event.target.value)}
              />
              <button
                className="om-btn om-btn-primary"
                style={{ alignSelf: 'flex-end', height: 46 }}
                disabled={!enabled || !provider.ready || !input.trim() || busy !== null}
                onClick={() => runParse(input)}
              >
                {busy === 'parse' ? <Spinner /> : <Icon name="send" size={16} />}
                解析草案
              </button>
            </div>
          </div>
        </section>

        {/* ---- 侧栏：事务与求解 ---- */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="om-card">
            <h2 style={sideTitle}>
              <Icon name="shield" size={16} /> 事务状态
            </h2>
            <ul style={statusList}>
              <li>
                <Pill text={pending ? '待确认草案' : '无待处理草案'} tone={pending ? 'warn' : 'muted'} />
              </li>
              <li>
                <Pill
                  text={agent.undo_batch_id ? '可撤销最近修改' : '无可撤销修改'}
                  tone={agent.undo_batch_id ? 'ok' : 'muted'}
                />
              </li>
              <li>
                <Pill
                  text={provider.ready ? `服务已配置 · ${provider.model ?? ''}` : 'Provider 未配置'}
                  tone={provider.ready ? 'ok' : 'warn'}
                />
              </li>
            </ul>
            {agent.undo_batch_id && (
              <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                <button className="om-btn" onClick={undoBatch} disabled={busy !== null}>
                  <Icon name="undo" size={15} /> 撤销修改
                </button>
                <button className="om-btn om-btn-primary" onClick={solveConfirmed} disabled={busy !== null}>
                  {busy === 'solve' ? <Spinner /> : <Icon name="gantt" size={15} />}
                  重新排程
                </button>
              </div>
            )}
          </section>

          {solve && (
            <section className="om-card">
              <h2 style={sideTitle}>
                <Icon name="chart" size={16} /> 当前证明
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
                <Pill text={view.headline} tone={view.tone} dot={view.tone !== 'muted'} />
                <span style={{ fontSize: '0.85rem', color: 'var(--text-2)' }}>
                  Makespan {solve.makespan_slots ?? '—'} 槽 · 求解 {solve.wall_time_seconds.toFixed(3)}s
                </span>
                <button className="om-btn" style={{ marginTop: 6 }} onClick={() => onNavigate('schedule')}>
                  <Icon name="gantt" size={15} /> 查看甘特图
                </button>
              </div>
            </section>
          )}

          <Note>
            <Icon name="shield" size={18} />
            <span>
              撤销只恢复输入数据，不恢复过期的求解证明；AI 草案永远先预览、后确认、可撤销。
            </span>
          </Note>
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

const statusList = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
} as const
