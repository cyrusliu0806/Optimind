import type { ReactNode } from 'react'

import { useCountUp } from '../lib/useCountUp'
import { Icon } from '../lib/icons'

export function Pill({
  text,
  tone = 'muted',
  dot = false,
}: {
  text: string
  tone?: 'muted' | 'ok' | 'warn' | 'danger'
  dot?: boolean
}) {
  const cls = tone === 'muted' ? '' : `om-pill-${tone}`
  return (
    <span className={`om-pill ${cls}`}>
      {dot && <span className="om-dot" />}
      {text}
    </span>
  )
}

export function PageHeader({
  kicker,
  title,
  subtitle,
  chips,
}: {
  kicker: string
  title: string
  subtitle: string
  chips?: ReactNode
}) {
  return (
    <header className="om-enter" style={{ marginBottom: 26 }}>
      <div className="om-kicker">{kicker}</div>
      <h1 className="om-title">{title}</h1>
      <div className="om-subtitle">{subtitle}</div>
      {chips && <div className="om-chip-row">{chips}</div>}
    </header>
  )
}

function CountUpValue({ value }: { value: number }) {
  const display = useCountUp(value)
  // 计数过程中的小数只对求解耗时这类小数值有意义；整数指标按整数滚动。
  const rounded = Number.isInteger(value) ? Math.round(display) : Number(display.toFixed(4))
  return <>{rounded}</>
}

export function MetricCard({
  icon,
  label,
  value,
  note,
  delay = 0,
}: {
  icon: string
  label: string
  value: ReactNode
  note?: string
  delay?: number
}) {
  return (
    <div className="om-metric om-enter" style={{ animationDelay: `${delay}ms` }}>
      <div className="om-metric-top">
        <span className="om-icon-chip">
          <Icon name={icon} size={16} />
        </span>
        <span className="om-metric-label">{label}</span>
      </div>
      <div className="om-metric-value">
        {typeof value === 'number' ? <CountUpValue value={value} /> : value}
      </div>
      {note && <div className="om-metric-note">{note}</div>}
    </div>
  )
}

export function Note({
  tone = 'muted',
  children,
}: {
  tone?: 'muted' | 'ok' | 'warn' | 'danger'
  children: ReactNode
}) {
  return <div className={`om-note om-note-${tone}`}>{children}</div>
}

export function Spinner() {
  return <span className="om-spinner" />
}
