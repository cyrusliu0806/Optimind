import { useState } from 'react'

import { Icon } from './lib/icons'
import { LangProvider, useLang } from './lib/i18n'
import { HomePage } from './pages/Overview'
import { StudioPage } from './pages/Studio'
import { ArenaPage } from './pages/Arena'
import { AgentWorkspacePage } from './pages/AgentWorkspace'
import { AgentIQPage } from './pages/AgentIQ'
import { VerifyCenterPage } from './pages/VerifyCenter'
import { ResearchPage } from './pages/Research'
import optimindMark from './assets/brand/optimind-mark-64.png'

// ---- Optimind product IA（正式产品信息架构）----
// 七个产品模块，全部独立运行（仅依赖 8031 求解服务）。
// legacy VeriFlow 工作台已移除（其代码归属私有 lineage 仓库）——
// 公共产品不保留不可用页面。
// Seven product modules, fully standalone (only the 8031 solver service).
// The legacy VeriFlow workbench was removed here: its code lives in the
// private lineage repository and this public product ships no dead pages.
const PRODUCT_NAV = [
  { key: 'home', label: 'nav.home' },
  { key: 'studio', label: 'nav.studio' },
  { key: 'arena', label: 'nav.arena' },
  { key: 'agentws', label: 'nav.agentws' },
  { key: 'agentiq', label: 'nav.agentiq' },
  { key: 'verify', label: 'nav.verify' },
  { key: 'researchlab', label: 'nav.research' },
] as const


type PageKey = (typeof PRODUCT_NAV)[number]['key']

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

  const productBody =
    page === 'home' ? <HomePage onNavigate={(key) => setPage(key as PageKey)} />
    : page === 'studio' ? <StudioPage />
    : page === 'arena' ? <ArenaPage />
    : page === 'agentws' ? <AgentWorkspacePage />
    : page === 'agentiq' ? <AgentIQPage />
    : page === 'verify' ? <VerifyCenterPage />
    : page === 'researchlab' ? <ResearchPage />
    : null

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
          <button className="om-btn" onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}>
            {t('shell.lang')}
          </button>
          <div style={{ color: 'var(--text-3)', fontSize: '0.62rem', lineHeight: 1.6 }}>
            Every answer passes an independent verifier. The LLM proposes; mathematics decides.
          </div>
        </div>
      </aside>

      <main className="om-main">{productBody}</main>
    </div>
  )
}

function productIcon(key: string) {
  const icon = { home: 'chart', studio: 'cpu', arena: 'branch', agentws: 'send', agentiq: 'brain', verify: 'shield', researchlab: 'search' }[key] ?? 'chart'
  return <Icon name={icon} size={17} />
}
