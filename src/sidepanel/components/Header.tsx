import { Logo } from '../../shared/Logo'

export function Header({ model, onNewChat }: { model?: string; onNewChat: () => void }) {
  return (
    <header className="flex items-center gap-2.5 border-b border-ink-800 bg-ink-900/80 px-3.5 py-2.5 backdrop-blur">
      <div className="grid size-8 place-items-center rounded-lg bg-spidy-500/12 text-spidy-500">
        <Logo size={22} />
      </div>
      <div className="min-w-0 flex-1 leading-tight">
        <div className="text-[15px] font-semibold tracking-tight text-white">Spidy</div>
        <div className="truncate text-[11px] text-ink-400">{model ? `Groq · ${model}` : 'Groq'}</div>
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
      className="grid size-8 place-items-center rounded-lg text-ink-400 transition-colors hover:bg-ink-800 hover:text-white"
    >
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </button>
  )
}
