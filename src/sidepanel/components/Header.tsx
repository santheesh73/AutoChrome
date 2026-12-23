import { useEffect, useRef, useState } from 'react'
import { Logo } from '../../shared/Logo'
import type { Routine } from '../../shared/types'

interface Props {
  model?: string
  provider?: string
  onNewChat: () => void
  routines: Routine[]
  onRunRoutine: (r: Routine) => void
  busy: boolean
}

export function Header({ model, provider, onNewChat, routines, onRunRoutine, busy }: Props) {
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !menu.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  return (
    <header className="relative z-30 flex items-center gap-2.5 border-b border-white/5 bg-ink-950/70 px-3.5 py-2.5 backdrop-blur-md">
      <div className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-spidy-500/20 to-spidy-900/40 text-spidy-500 ring-1 ring-spidy-500/20">
        <Logo size={22} />
      </div>
      <div className="min-w-0 flex-1 leading-tight">
        <div className="text-[15px] font-semibold tracking-tight text-white">Spidy</div>
        <div className="flex items-center gap-1.5 truncate text-[11px] text-ink-400">
          <span className={`size-1.5 shrink-0 rounded-full transition-colors ${busy ? 'pulse-ring bg-spidy-400' : 'bg-emerald-400/90'}`} aria-hidden="true" />
          <span className="truncate" title={model}>{model ? `${provider ?? 'Groq'} · ${model.split('/').pop()}` : (provider ?? 'Groq')}</span>
        </div>
      </div>
      <div className="relative" ref={menu}>
        <IconButton label="Routines" onClick={() => setOpen(!open)}>
          <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />
        </IconButton>
        {open && (
          <div className="menu-in absolute right-0 top-10 z-20 w-64 overflow-hidden rounded-xl border border-ink-700 bg-ink-850 shadow-2xl shadow-black/50" role="menu">
            <div className="px-3 pb-1 pt-2.5 text-[11px] font-medium uppercase tracking-wide text-ink-500">Run a routine</div>
            {routines.length === 0 && <p className="px-3 pb-2 text-[12.5px] text-ink-400">No routines yet. Save prompts you use often and Spidy can even run them on a schedule.</p>}
            {routines.map((r) => (
              <button
                key={r.id}
                role="menuitem"
                disabled={busy}
                onClick={() => {
                  setOpen(false)
                  onRunRoutine(r)
                }}
                className="block w-full px-3 py-2 text-left hover:bg-ink-800 disabled:opacity-40"
              >
                <span className="block text-[13px] text-white">⚡ {r.name}</span>
                <span className="block truncate text-[11.5px] text-ink-400">{r.prompt}</span>
              </button>
            ))}
            <button
              onClick={() => {
                setOpen(false)
                void chrome.tabs.create({ url: chrome.runtime.getURL('src/options/index.html#routines') })
              }}
              className="block w-full border-t border-ink-700 px-3 py-2 text-left text-[12.5px] text-spidy-400 hover:bg-ink-800"
            >
              Manage routines…
            </button>
          </div>
        )}
      </div>
      <IconButton label="New chat" onClick={onNewChat}>
        <path d="M12 5v14M5 12h14" />
      </IconButton>
      <IconButton label="Settings" onClick={() => chrome.runtime.openOptionsPage()}>
        <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
      </IconButton>
    </header>
  )
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className="grid size-8 place-items-center rounded-lg text-ink-400 transition-colors hover:bg-white/8 hover:text-white active:scale-95"
    >
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </button>
  )
}
