import { useEffect, useState } from 'react'

import type { AgentTurn, Snapshot } from './lib/api'
import { api } from './lib/api'
import { Icon } from './lib/icons'
import { LangProvider, useLang } from './lib/i18n'
import { HomePage } from './pages/Overview'
import { StudioPage } from './pages/Studio'
import { ArenaPage } from './pages/Arena'
import { AgentIQPage } from './pages/AgentIQ'
import { VerifyCenterPage } from './pages/VerifyCenter'
import { AgentWorkspacePage } from './pages/AgentWorkspace'
import { ResearchPage } from './pages/Research'
import { OverviewPage } from './pages/WorkbenchOverview'
import { DataPage } from './pages/Data'
import { SchedulePage } from './pages/Schedule'
import { ReplanPage } from './pages/Replan'
import { ExecutionPage } from './pages/Execution'
import { DiagnosticsPage } from './pages/Diagnostics'
import { AgentHubPage } from './pages/AgentHub'
import { EvidencePage } from './pages/Evidence'
import optimindMark from './assets/brand/optimind-mark-64.png'

// ---- Optimind product IA（正式产品信息架构）----
// Workspace = 六个产品模块（独立运行，仅需 8031 求解服务）；
// VeriFlow Research Workbench = 既有科研模块（需其独立后端），如实标注、不隐藏历史。
const PRODUCT_NAV = [
  { key: 'home', label: 'nav.home' },
  { key: 'studio', label: 'nav.studio' },
  { key: 'arena', label: 'nav.arena' },
  { key: 'agentws', label: 'nav.agentws' },
  { key: 'agentiq', label: 'nav.agentiq' },
  { key: 'verify', label: 'nav.verify' },
  { key: 'researchlab', label: 'nav.research' },
] as const

const WORKBENCH_NAV = [
  { key: 'overview', label: '工作台', icon: 'chart' },
  { key: 'research', label: '科研智能体', icon: 'brain' },
  { key: 'data', label: '任务与资源', icon: 'server' },
  { key: 'schedule', label: '智能排程', icon: 'gantt' },
  { key: 'execution', label: '实验执行', icon: 'activity' },
  { key: 'replan', label: '动态调度', icon: 'refresh' },
  { key: 'diagnostics', label: '冲突诊断', icon: 'shield' },
  { key: 'evidence', label: '决策证据', icon: 'download' },
] as const

const PRODUCT_KEYS = new Set<string>(PRODUCT_NAV.map((n) => n.key))

type PageKey = (typeof PRODUCT_NAV)[number]['key'] | (typeof WORKBENCH_NAV)[number]['key']

export default function App() {
  return (
    <LangProvider>
      <AppBody />
    </LangProvider>
  )
}

function AppBody() {
  const { t, lang, setLang } = useLang()
  const [page, setPage] = useState<PageKey>('home')
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [probed, setProbed] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [thread, setThread] = useState<AgentTurn[]>([])
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null)
  const [timeOrigin, setTimeOrigin] = useState(() => ({
    date: new Date().toISOString().slice(0, 10),
    time: '08:30',
  }))

  // 惰性探测：Optimind 产品页零后端依赖，仅在用户进入 VeriFlow 工作台时探测一次，
  // 避免独立产品在无后端环境下持续产生失败请求与控制台错误。
  // Lazy probe: product pages need no backend; probe once only when the user
  // enters the legacy workbench — no standing failed requests, no console noise.
  useEffect(() => {
    if (page === 'overview' && !probed) {
      setProbed(true)
      api
        .state()
        .then(setSnapshot)
        .catch((error: Error) => setLoadError(error.message))
    }
  }, [page, probed])

  async function logout() {
    if (loggingOut) return
    setLoggingOut(true)
    try {
      await api.sessionLogout()
      const fresh = await api.state()
      setSnapshot(fresh)
      setThread([])
      setPage('home')
    } catch {
      /* 登出失败保留当前状态，按钮恢复可用 */
    } finally {
      setLoggingOut(false)
    }
  }

  const productBody =
    page === 'home' ? <HomePage onNavigate={(key) => setPage(key as PageKey)} />
    : page === 'studio' ? <StudioPage />
    : page === 'arena' ? <ArenaPage />
    : page === 'agentws' ? <AgentWorkspacePage />
    : page === 'agentiq' ? <AgentIQPage />
    : page === 'verify' ? <VerifyCenterPage />
    : page === 'researchlab' ? <ResearchPage />
    : null

  // ---- Optimind standalone shell（产品壳：无需 VeriFlow 后端）----
  // product pages always available; workbench pages require the legacy backend.
  const workbenchUnavailable = !snapshot

  function navClick(key: string) {
    setPage(key as PageKey)
  }

  return (
    <div className="om-shell">
      <aside className="om-sidebar">
        <div className="om-brand">
          <img src={optimindMark} alt="Optimind" className="om-brand-mark" style={{ height: 34, width: 34 }} />
          <div style={{ minWidth: 0 }}>
            <div className="om-brand-name" style={{ fontSize: 20 }}>Optimind</div>
            <div className="om-brand-sub">{t('brand.tagline')}</div>
          </div>
        </div>

        <nav style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <div style={{ color: 'var(--text-3)', fontSize: '0.62rem', letterSpacing: '0.12em', textTransform: 'uppercase', padding: '6px 10px 2px' }}>
            {t('nav.workspace')}
          </div>
          {PRODUCT_NAV.map((item) => (
            <button
              key={item.key}
              className={`om-nav-item ${page === item.key ? 'active' : ''}`}
              onClick={() => navClick(item.key)}
            >
              {productIcon(item.key)}
              {t(item.label as never)}
            </button>
          ))}
          <div style={{ color: 'var(--text-3)', fontSize: '0.62rem', letterSpacing: '0.12em', textTransform: 'uppercase', padding: '10px 10px 2px' }}>
            {t('nav.veriflow.group')}
          </div>
          {WORKBENCH_NAV.map((item) => (
            <button
              key={item.key}
              className={`om-nav-item ${page === item.key ? 'active' : ''}`}
              onClick={() => navClick(item.key)}
              style={{ opacity: workbenchUnavailable ? 0.55 : 1 }}
            >
              <Icon name={item.icon} size={16} />
              {item.label}
            </button>
          ))}
        </nav>

        <div style={{ flex: 1 }} />
        <div
          style={{
            borderTop: '1px solid var(--border)',
            paddingTop: 12,
            marginTop: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ color: 'var(--text-3)', fontSize: '0.64rem', lineHeight: 1.6 }}>
            {workbenchUnavailable ? t('shell.backendDown') : ''}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="om-btn" style={{ fontSize: '0.74rem', padding: '5px 10px', flex: 1 }} onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}>
              {t('shell.lang')}
            </button>
            {snapshot && (
              <button className="om-btn" style={{ fontSize: '0.74rem', padding: '5px 10px', flex: 1 }} onClick={logout} disabled={loggingOut}>
                <Icon name="undo" size={13} />
                {loggingOut ? '…' : t('shell.logout')}
              </button>
            )}
          </div>
        </div>
      </aside>

      <main className="om-main">
        {PRODUCT_KEYS.has(page) && productBody}
        {!PRODUCT_KEYS.has(page) && workbenchUnavailable && (
          <div className="om-card" style={{ maxWidth: 460, margin: '60px auto', textAlign: 'center' }}>
            <Icon name="alert" size={26} className="text-amber-400" />
            <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.05rem', margin: '12px 0 8px' }}>
              {t('nav.veriflow.group')}
            </h2>
            <p style={{ color: 'var(--text-2)', fontSize: '0.84rem', lineHeight: 1.7 }}>
              {t('shell.backendDown')}
              {loadError ? <><br /><code style={codeStyle}>{loadError}</code></> : null}
            </p>
            <button className="om-btn" onClick={() => navClick('home')}>{t('nav.home')} →</button>
          </div>
        )}
        {!PRODUCT_KEYS.has(page) && !workbenchUnavailable && (
          <>
            {page === 'overview' && (
              <OverviewPage
                snapshot={snapshot}
                onSnapshot={setSnapshot}
                onNavigate={(key) => navClick(key)}
                thread={thread}
                timeOrigin={timeOrigin}
                onAsk={(prompt) => {
                  setPendingPrompt(prompt)
                  setPage('research')
                }}
              />
            )}
            {page === 'research' && (
              <AgentHubPage
                snapshot={snapshot}
                onSnapshot={setSnapshot}
                onNavigate={(key) => navClick(key)}
                thread={thread}
                setThread={setThread}
                pendingPrompt={pendingPrompt}
                onPendingPromptConsumed={() => setPendingPrompt(null)}
              />
            )}
            {page === 'data' && <DataPage snapshot={snapshot} onSnapshot={setSnapshot} />}
            {page === 'schedule' && (
              <SchedulePage snapshot={snapshot} onSnapshot={setSnapshot} timeOrigin={timeOrigin} onTimeOrigin={setTimeOrigin} />
            )}
            {page === 'replan' && <ReplanPage snapshot={snapshot} onSnapshot={setSnapshot} />}
            {page === 'execution' && (
              <ExecutionPage snapshot={snapshot} onSnapshot={setSnapshot} onNavigate={(key) => navClick(key)} />
            )}
            {page === 'diagnostics' && <DiagnosticsPage snapshot={snapshot} onSnapshot={setSnapshot} />}
            {page === 'evidence' && <EvidencePage snapshot={snapshot} />}
          </>
        )}
      </main>
    </div>
  )
}

function productIcon(key: string) {
  const icon = { home: 'chart', studio: 'cpu', arena: 'branch', agentws: 'send', agentiq: 'brain', verify: 'shield', researchlab: 'search' }[key] ?? 'chart'
  return <Icon name={icon} size={17} />
}

const codeStyle = {
  fontFamily: 'Space Grotesk, monospace',
  fontSize: '0.8rem',
  background: 'rgba(148,163,184,0.1)',
  padding: '2px 7px',
  borderRadius: 6,
} as const
void codeStyle
