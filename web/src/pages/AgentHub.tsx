import { useState } from 'react'

import type { AgentTurn, Snapshot } from '../lib/api'
import { solveView } from '../lib/api'
import { AgentConsole } from '../components/AgentConsole'
import { PageHeader, Pill } from '../components/ui'
import { AgentPage } from './Agent'
import { ResearchAgentPage } from './ResearchAgent'

type Tab = 'unified' | 'assistant' | 'orchestrator'

const TABS: { key: Tab; label: string; hint: string }[] = [
  { key: 'unified', label: '统一智能体', hint: '自然语言 · 查询 / 修复 / 澄清 / 解析' },
  { key: 'assistant', label: '约束助手', hint: '自由文本 → 约束修改草案' },
  { key: 'orchestrator', label: '工具编排 Agent', hint: '目标驱动 · 受控工具链' },
]

export function AgentHubPage({
  snapshot,
  onSnapshot,
  onNavigate,
  thread,
  setThread,
  pendingPrompt = null,
  onPendingPromptConsumed,
}: {
  snapshot: Snapshot
  onSnapshot: (next: Snapshot) => void
  onNavigate: (page: string) => void
  thread: AgentTurn[]
  setThread: (update: (prev: AgentTurn[]) => AgentTurn[]) => void
  pendingPrompt?: string | null
  onPendingPromptConsumed?: () => void
}) {
  const [tab, setTab] = useState<Tab>('unified')
  const view = solveView(snapshot.results.effective ?? snapshot.results.solve)

  return (
    <>
      <PageHeader
        kicker="Research agent · unified entry"
        title="科研智能体"
        subtitle="自然语言驱动的科研决策：查询、故障修复、规程澄清与约束解析，全部经真实工具调用与独立验证。"
        chips={
          <>
            <Pill text={view.headline} tone={view.tone === 'ok' ? 'ok' : 'muted'} dot={view.tone === 'ok'} />
            <Pill
              text={snapshot.provider.ready ? `模型：${snapshot.provider.model ?? '已配置'}` : '模型未启用（确定性功能可用）'}
              tone={snapshot.provider.ready ? 'ok' : 'muted'}
              dot={snapshot.provider.ready}
            />
          </>
        }
      />

      <div style={{ display: 'flex', gap: 8, marginBottom: 18, flexWrap: 'wrap' }}>
        {TABS.map((item) => (
          <button
            key={item.key}
            className={`om-choice ${tab === item.key ? 'selected' : ''}`}
            style={{ width: 'auto', padding: '8px 16px', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}
            onClick={() => setTab(item.key)}
          >
            <span style={{ fontWeight: 600 }}>{item.label}</span>
            <span style={{ fontSize: 11.5, color: tab === item.key ? 'var(--accent)' : 'var(--text-3)' }}>
              {item.hint}
            </span>
          </button>
        ))}
      </div>

      {tab === 'unified' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 300px', gap: 16, alignItems: 'start' }}>
          <section className="om-card" style={{ minWidth: 0 }}>
            <AgentConsole
              snapshot={snapshot}
              onSnapshot={onSnapshot}
              onNavigate={onNavigate}
              thread={thread}
              setThread={setThread}
              variant="full"
              pendingPrompt={pendingPrompt}
              onPendingPromptConsumed={onPendingPromptConsumed}
            />
          </section>
          <aside style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
            <section className="om-card" style={{ padding: '14px 16px' }}>
              <h2 style={{ margin: '0 0 10px', fontFamily: 'var(--font-display)', fontSize: '0.95rem', fontWeight: 600 }}>
                当前计划与验证
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.84rem', color: 'var(--text-2)' }}>
                {(() => {
                  const solve = snapshot.results.effective ?? snapshot.results.solve
                  const candidates = snapshot.workflow?.versions.filter((version) => version.status === 'CANDIDATE') ?? []
                  const down = (snapshot.execution?.replay?.machines ?? []).filter((machine) => machine.status === 'DOWN')
                  return (
                    <>
                      <span>
                        {solve?.schedule?.length
                          ? `有效计划${snapshot.results.effective?.version ? ` V${snapshot.results.effective.version}` : ''} · Makespan ${solve.makespan_slots ?? '—'} 槽`
                          : '尚未生成排程'}
                      </span>
                      <span>
                        {solve && (solve.validation?.valid ?? solve.solution_valid)
                          ? '✓ 独立验证通过'
                          : solve
                            ? '验证未通过'
                            : '待求解后复核'}
                      </span>
                      <span>设备故障：{down.length ? down.map((machine) => machine.machine_id).join('、') : '无'}</span>
                      <span>
                        待审批候选：{candidates.length ? `V${candidates.map((version) => version.version).join('、V')}` : '无'}
                      </span>
                      <span>
                        实验规程窗口：{snapshot.instance.protocol_dependencies?.length ?? 0} 条（不可自动放宽）
                      </span>
                      {snapshot.results.repair?.result.solution_valid && (
                        <span>
                          已生成修复候选：代价 {snapshot.results.repair.result.repair_cost_total} · 待登记
                        </span>
                      )}
                    </>
                  )
                })()}
              </div>
            </section>
            <section className="om-card" style={{ padding: '14px 16px' }}>
              <h2 style={{ margin: '0 0 10px', fontFamily: 'var(--font-display)', fontSize: '0.95rem', fontWeight: 600 }}>
                执行事实
              </h2>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-2)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {(snapshot.execution?.events ?? []).slice(-4).reverse().map((event) => (
                  <span key={event.event_id}>
                    槽 {event.event_slot} · {event.event_type}
                    {event.task_id ? ` · ${event.task_id}` : event.machine_id ? ` · ${event.machine_id}` : ''}
                  </span>
                ))}
                {!snapshot.execution?.events?.length && <span>尚无执行事件——故障必须先登记为事实。</span>}
              </div>
            </section>
          </aside>
        </div>
      )}
      {tab === 'assistant' && <AgentPage snapshot={snapshot} onSnapshot={onSnapshot} onNavigate={onNavigate} />}
      {tab === 'orchestrator' && (
        <ResearchAgentPage snapshot={snapshot} onSnapshot={onSnapshot} onNavigate={onNavigate} />
      )}
    </>
  )
}
