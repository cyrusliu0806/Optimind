export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      role="img"
      aria-label="Optimind"
      style={{ display: "block", flexShrink: 0 }}
    >
      <rect width="128" height="128" rx="22" fill="#141926" />
      <path d="M24 92 L50 92 M24 64 L40 64 M24 36 L64 36" stroke="#334163" strokeWidth="4" strokeLinecap="round" />
      <rect x="24" y="24" width="80" height="80" rx="12" fill="none" stroke="#6B8AFF" strokeWidth="4.5" opacity="0.9" />
      <path d="M38 86 L60 58 L80 70 L94 40" fill="none" stroke="#EEF0F6" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="38" cy="86" r="6" fill="#6B8AFF" />
      <circle cx="60" cy="58" r="6" fill="#6B8AFF" />
      <circle cx="80" cy="70" r="6" fill="#34D399" />
      <circle cx="94" cy="40" r="9" fill="#FF785A" stroke="#141926" strokeWidth="3.5" />
    </svg>
  );
}
