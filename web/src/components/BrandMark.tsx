export function BrandMark({ size = 38 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      role="img"
      aria-label="Optimind"
      style={{ display: "block", flexShrink: 0 }}
    >
      <defs>
        <linearGradient id="om-bg-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0e2c3d" />
          <stop offset="100%" stopColor="#0a6c7e" />
        </linearGradient>
        <linearGradient id="om-ring-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#7de3f2" />
          <stop offset="100%" stopColor="#34d399" />
        </linearGradient>
      </defs>
      <rect width="128" height="128" rx="30" fill="url(#om-bg-g)" />
      <polygon
        points="64,17 104,40.5 104,87.5 64,111 24,87.5 24,40.5"
        fill="none"
        stroke="url(#om-ring-g)"
        strokeWidth="4.2"
        strokeLinejoin="round"
        opacity="0.92"
      />
      <polygon
        points="64,34 88,48 88,80 64,94 40,80 40,48"
        fill="none"
        stroke="#7de3f2"
        strokeWidth="1.8"
        strokeLinejoin="round"
        opacity="0.32"
      />
      <polyline
        points="36,78 53,55 72,67 92,37"
        fill="none"
        stroke="#f79f5e"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="36" cy="78" r="6" fill="#7de3f2" />
      <circle cx="53" cy="55" r="6" fill="#7de3f2" />
      <circle cx="72" cy="67" r="6" fill="#34d399" />
      <circle cx="92" cy="37" r="8" fill="#f79f5e" stroke="#0e2c3d" strokeWidth="3" />
    </svg>
  );
}
