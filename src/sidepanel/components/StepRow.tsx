import type { Step } from '../../shared/types'

export function StepRow({ step }: { step: Step }) {
  return (
    <div className={`rise flex items-start gap-2 px-2.5 py-1.5 text-[12.5px] ${step.status === 'running' ? 'shimmer' : ''}`}>
      <StatusIcon status={step.status} />
      <div className="min-w-0 flex-1 wrap-anywhere">
        <div className={step.status === 'denied' ? 'text-ink-500 line-through' : 'text-ink-200'}>{step.label}</div>
        {step.detail && <div className="mt-0.5 truncate text-[11.5px] text-red-300" title={step.detail}>{step.detail}</div>}
      </div>
    </div>
  )
}

function StatusIcon({ status }: { status: Step['status'] }) {
  if (status === 'running') return <span className="mt-0.5 size-3.5 shrink-0 animate-spin rounded-full border-2 border-ink-600 border-t-spidy-400" aria-label="Running" />
  const common = { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 3, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, className: 'mt-0.5 shrink-0' }
  if (status === 'ok')
    return (
      <svg {...common} className={`${common.className} text-emerald-400`} aria-label="Done">
        <path className="draw" d="M5 12.5 10 17 19 7" />
      </svg>
    )
  if (status === 'denied')
    return (
      <svg {...common} className={`${common.className} text-ink-500`} aria-label="Denied">
        <circle cx="12" cy="12" r="9" />
        <path d="M5.6 5.6l12.8 12.8" />
      </svg>
    )
  return (
    <svg {...common} className={`${common.className} text-red-400`} aria-label="Failed">
      <path className="draw" d="M6 6l12 12M18 6 6 18" />
    </svg>
  )
}
