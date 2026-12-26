import { useLang } from '../lib/i18n'
import hero768 from '../assets/brand/hero-768.webp'
import hero1280 from '../assets/brand/hero-1280.webp'
import hero1920 from '../assets/brand/hero-1920.webp'

// Overview 首页：非对称主视觉（左文案右计算网络）+ 真实能力与验证链。
// Landing: asymmetric hero (copy left, compute-network visual right) + real
// capabilities. 所有能力描述来自仓库真实实现，无装饰性假数据。
export function HomePage({ onNavigate }: { onNavigate: (key: string) => void }) {
  const { t } = useLang()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* ---- 非对称 Hero：左侧文案 + 右侧主视觉 ---- */}
      <section
        className="om-card"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(340px, 5fr) 7fr',
          gap: 24,
          alignItems: 'center',
          overflow: 'hidden',
          padding: 0,
        }}
      >
        <div style={{ padding: '28px 8px 28px 28px' }}>
          <div style={{ color: 'var(--accent)', fontSize: '0.68rem', letterSpacing: '0.16em', textTransform: 'uppercase', fontFamily: 'var(--font-mono)' }}>
            {t('home.kicker')}
          </div>
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(1.7rem, 2.6vw, 2.4rem)', margin: '10px 0 12px', lineHeight: 1.15, letterSpacing: '-0.02em' }}>
            {t('home.title1')}<br />
            <span style={{ color: 'var(--accent)' }}>{t('home.title2')}</span>
          </h1>
          <p style={{ color: 'var(--text-2)', fontSize: '0.88rem', lineHeight: 1.8, maxWidth: 460 }}>{t('home.intro')}</p>
          <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
            <button className="om-btn" onClick={() => onNavigate('studio')} style={{ fontWeight: 600, background: 'var(--accent)', color: '#00363d', borderColor: 'transparent' }}>
              {t('home.cta.studio')} →
            </button>
            <button className="om-btn" onClick={() => onNavigate('researchlab')}>{t('nav.research')}</button>
          </div>
          <div style={{ marginTop: 16, fontFamily: 'var(--font-mono)', fontSize: '0.68rem', color: 'var(--text-3)', letterSpacing: '0.02em' }}>
            cp-sat · hungarian · dp-exact · dispatching · local-search — verified by independent recomputation
          </div>
        </div>
        <img
          src={hero1920}
          srcSet={`${hero768} 768w, ${hero1280} 1280w, ${hero1920} 1920w`}
          sizes="(max-width: 900px) 100vw, 62vw"
          alt="Optimind — constraints converging into verified decisions"
          style={{ width: '100%', height: '100%', objectFit: 'cover', minHeight: 260, display: 'block' }}
        />
      </section>

      {/* ---- 三题型 ---- */}
      <section className="om-card">
        <h2 style={{ fontSize: '0.92rem', margin: 0 }}>{t('home.problems.title')}</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10, marginTop: 12 }}>
          {(['knapsack', 'assignment', 'jobshop'] as const).map((k) => (
            <div key={k} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 14, background: 'var(--bg)' }}>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.82rem', fontWeight: 600, color: 'var(--accent)' }}>
                {k === 'knapsack' ? 'Knapsack' : k === 'assignment' ? 'Assignment' : 'Job-Shop'}
              </div>
              <div style={{ color: 'var(--text-2)', fontSize: '0.76rem', marginTop: 6, lineHeight: 1.6 }}>
                {t(`home.problems.${k}` as never)}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ---- 验证链（语义分层：求解器声明 ≠ 独立验证 ≠ 最优性证明） ---- */}
      <section className="om-card">
        <h2 style={{ fontSize: '0.92rem', margin: 0 }}>{t('home.chain.title')}</h2>
        <ol style={{ margin: '12px 0 0', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.82rem', lineHeight: 1.7, color: 'var(--text-2)' }}>
          <li>{t('home.chain.1')}</li>
          <li>{t('home.chain.2')}</li>
          <li>{t('home.chain.3')}</li>
          <li>{t('home.chain.4')}</li>
        </ol>
      </section>

      {/* ---- 快速体验 ---- */}
      <section className="om-card">
        <h2 style={{ fontSize: '0.92rem', margin: 0 }}>{t('home.try.title')}</h2>
        <ol style={{ margin: '12px 0 14px', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.82rem', lineHeight: 1.7, color: 'var(--text-2)' }}>
          <li>{t('home.try.1')}</li>
          <li>{t('home.try.2')}</li>
          <li>{t('home.try.3')}</li>
        </ol>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="om-btn" onClick={() => onNavigate('arena')}>{t('nav.arena')} →</button>
          <button className="om-btn" onClick={() => onNavigate('agentiq')}>{t('nav.agentiq')} →</button>
          <button className="om-btn" onClick={() => onNavigate('verify')}>{t('nav.verify')} →</button>
        </div>
      </section>
    </div>
  )
}
