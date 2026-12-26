// 统一 24 viewBox / 1.8 stroke 线性图标，与后端 Streamlit 主题共用同一套形制。
import type { ReactElement } from 'react'

const PATHS: Record<string, ReactElement> = {
  server: (
    <>
      <rect x="3" y="4" width="18" height="7" rx="2" />
      <rect x="3" y="13" width="18" height="7" rx="2" />
      <path d="M7 7.5h.01M7 16.5h.01" />
    </>
  ),
  tasks: (
    <>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <path d="M4 6h1M4 12h1M4 18h1" />
    </>
  ),
  gantt: (
    <>
      <rect x="3" y="5" width="10" height="4" rx="1" />
      <rect x="8" y="11" width="12" height="4" rx="1" />
      <rect x="5" y="17" width="9" height="4" rx="1" />
    </>
  ),
  refresh: (
    <>
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z" />
      <path d="M9 12l2 2 4-4" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  cpu: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <path d="M10 10h4v4h-4zM12 2v4M12 18v4M2 12h4M18 12h4M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" />
    </>
  ),
  check: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.5 12.5l2.5 2.5 4.5-5" />
    </>
  ),
  alert: (
    <>
      <path d="M12 4l9 15H3z" />
      <path d="M12 10v4M12 16.5h.01" />
    </>
  ),
  activity: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  sliders: (
    <>
      <path d="M5 21V13M5 9V3M12 21v-9M12 8V3M19 21v-5M19 12V3" />
      <path d="M2 11h6M9 16h6M16 14h6" />
    </>
  ),
  branch: (
    <>
      <circle cx="6" cy="5" r="2.2" />
      <circle cx="6" cy="19" r="2.2" />
      <circle cx="18" cy="9" r="2.2" />
      <path d="M6 7.2v9.6M18 11.2c0 3-4 3.5-9 4.5" />
    </>
  ),
  send: <path d="M4 12l16-8-5 16-3.5-6.5L4 12z" />,
  undo: (
    <>
      <path d="M3 12a9 9 0 1 0 2.64-6.36" />
      <path d="M3 3v6h6" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v12M7 10l5 5 5-5" />
      <path d="M4 21h16" />
    </>
  ),
  brain: (
    <>
      <path d="M9.5 3.5A3 3 0 0 0 6.5 6.4 3.2 3.2 0 0 0 4 9.5c0 1 .4 1.9 1.1 2.5A3.3 3.3 0 0 0 4 14.5c0 1.8 1.5 3.3 3.3 3.3h.4a2.8 2.8 0 0 0 5.3.7V5.2a2.9 2.9 0 0 0-3.5-1.7z" />
      <path d="M14.5 3.5a3 3 0 0 1 3 2.9 3.2 3.2 0 0 1 2.5 3.1c0 1-.4 1.9-1.1 2.5a3.3 3.3 0 0 1 1.1 2.5c0 1.8-1.5 3.3-3.3 3.3h-.4a2.8 2.8 0 0 1-5.3.7" />
    </>
  ),
  wrench: <path d="M14.5 6.5a4.5 4.5 0 0 0-6 5.7L3 17.7V21h3.3l5.5-5.5a4.5 4.5 0 0 0 5.7-6l-3 3-2.8-.7-.7-2.8 3.5-2.7z" />,
  chart: (
    <>
      <path d="M4 20V4M4 20h16" />
      <path d="M8 16v-5M12 16V8M16 16v-3M20 16V6" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l5 5" />
    </>
  ),
}

export function Icon({
  name,
  size = 18,
  className,
}: {
  name: keyof typeof PATHS | string
  size?: number
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {PATHS[name] ?? PATHS.activity}
    </svg>
  )
}

export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="#34D399"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 2l8 4.5v9L12 22l-8-6.5v-9z" />
      <path d="M12 8v8M8.5 10v4M15.5 10v4" />
    </svg>
  )
}
