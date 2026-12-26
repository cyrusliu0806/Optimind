export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      role="img"
      aria-label="Optimind"
      className="om-brand-mark"
      style={{ display: "block", flexShrink: 0 }}
    >
      <defs>
        <linearGradient id="om-mark-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0f1b2e" />
          <stop offset="100%" stopColor="#192a42" />
        </linearGradient>
        <linearGradient id="om-mark-cyan" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#68d8e9" />
          <stop offset="100%" stopColor="#10b981" />
        </linearGradient>
      </defs>
      <rect width="128" height="128" rx="28" fill="url(#om-mark-bg)" />
      <polygon
        points="64,18 104,41 104,87 64,110 24,87 24,41"
        fill="none"
        stroke="url(#om-mark-cyan)"
        strokeWidth="4.5"
        strokeLinejoin="round"
      />
      <polyline
        points="38,76 54,54 72,66 90,38"
        fill="none"
        stroke="#ffb77e"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="38" cy="76" r="6" fill="#68d8e9" />
      <circle cx="54" cy="54" r="6" fill="#68d8e9" />
      <circle cx="72" cy="66" r="6" fill="#10b981" />
      <circle cx="90" cy="38" r="7.5" fill="#ffb77e" stroke="#0c1322" strokeWidth="2.5" />
    </svg>
  );
}
