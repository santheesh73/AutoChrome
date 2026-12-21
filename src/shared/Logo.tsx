/** Spidy's mark: a small spider hanging from a thread. Original artwork. */
export function Logo({ size = 24, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <path d="M32 2v16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.55" />
      <g stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M25 31 15 22 9 27" />
        <path d="M24 36 12 33 5 39" />
        <path d="M24 41 12 44 7 52" />
        <path d="M26 46 18 53 15 61" />
        <path d="M39 31 49 22 55 27" />
        <path d="M40 36 52 33 59 39" />
        <path d="M40 41 52 44 57 52" />
        <path d="M38 46 46 53 49 61" />
      </g>
      <circle cx="32" cy="24" r="6.5" fill="currentColor" />
      <ellipse cx="32" cy="40" rx="9.5" ry="11.5" fill="currentColor" />
      <circle cx="29.6" cy="23" r="1.6" style={{ fill: 'var(--color-ink-950)' }} />
      <circle cx="34.4" cy="23" r="1.6" style={{ fill: 'var(--color-ink-950)' }} />
    </svg>
  )
}
