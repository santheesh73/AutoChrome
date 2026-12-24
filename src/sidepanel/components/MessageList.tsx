import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Logo } from '../../shared/Logo'
import { send } from '../connection'
import type { Routine } from '../../shared/types'
import { useStore, type Part, type Turn } from '../store'
import { StepRow } from './StepRow'

const SUGGESTIONS: { text: string; icon: string }[] = [
  { text: 'Summarise this page', icon: 'M4 6h16M4 12h16M4 18h10' },
  { text: 'What tabs do I have open?', icon: 'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z' },
  { text: 'Search Google for the best laptops under ₹60,000', icon: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.3-4.3' },
  { text: 'Find the contact email on this website', icon: 'M4 6h16v12H4zM4 7l8 6 8-6' },
]

export function MessageList({ onSuggestion, routines, onRunRoutine }: { onSuggestion: (text: string) => void; routines: Routine[]; onRunRoutine: (r: Routine) => void }) {
  const turns = useStore((s) => s.turns)
  const busy = useStore((s) => s.busy)
  const ref = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const [away, setAway] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [turns])

  if (!turns.length) {
    return (
      <div className="rise flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-8 text-center">
        <div className="grid size-16 place-items-center rounded-2xl bg-gradient-to-br from-spidy-500/20 to-spidy-900/40 text-spidy-500 shadow-[0_0_48px_-8px] shadow-spidy-500/40 ring-1 ring-spidy-500/25">
          <Logo size={40} className="sway" />
        </div>
        <h1 className="mt-5 text-xl font-semibold tracking-tight text-white">Hi, I'm Spidy</h1>
        <p className="mt-1.5 max-w-64 text-[13px] leading-relaxed text-ink-400">I can read pages, search, click, type and juggle your tabs. What should I do?</p>
        <div className="mt-6 flex w-full max-w-80 flex-col gap-2">
          {SUGGESTIONS.map((s, i) => (
            <button
              key={s.text}
              onClick={() => onSuggestion(s.text)}
              style={{ animationDelay: `${80 + i * 60}ms` }}
              className="rise-in group flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.03] px-3.5 py-2.5 text-left text-[13px] text-ink-200 transition-all hover:-translate-y-px hover:border-spidy-500/40 hover:bg-white/[0.06] hover:text-white"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-ink-500 transition-colors group-hover:text-spidy-400" aria-hidden="true">
                <path d={s.icon} />
              </svg>
              <span className="flex-1">{s.text}</span>
            </button>
          ))}
        </div>
        {routines.length > 0 && (
          <div className="mt-5 flex w-full max-w-80 flex-wrap justify-center gap-1.5">
            {routines.slice(0, 6).map((r) => (
              <button
                key={r.id}
                onClick={() => onRunRoutine(r)}
                title={r.prompt}
                className="rounded-full border border-spidy-500/30 bg-spidy-900/30 px-3 py-1 text-[12px] text-spidy-400 transition-colors hover:bg-spidy-900/60"
              >
                ⚡ {r.name}
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  const last = turns[turns.length - 1]
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
          setAway(!pinned.current)
        }}
        className="flex-1 space-y-5 overflow-y-auto px-3.5 py-4"
        aria-live="polite"
      >
        {turns.map((t) => (t.role === 'user' ? <UserBubble key={t.id} text={t.text ?? ''} viaVoice={t.viaVoice} /> : <AssistantTurn key={t.id} turn={t} thinking={busy && t === last} />))}
      </div>
      {away && (
        <button
          onClick={() => ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' })}
          aria-label="Jump to latest"
          className="absolute bottom-3 left-1/2 grid size-8 -translate-x-1/2 place-items-center rounded-full border border-white/10 bg-ink-800/95 text-ink-200 shadow-lg shadow-black/40 backdrop-blur hover:text-white"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12l7 7 7-7" /></svg>
        </button>
      )}
    </div>
  )
}

function UserBubble({ text, viaVoice }: { text: string; viaVoice?: boolean }) {
  return (
    <div className="rise flex justify-end">
      <div className="max-w-[85%] whitespace-pre-wrap wrap-anywhere rounded-2xl rounded-br-md bg-gradient-to-br from-spidy-600 to-spidy-700 px-3.5 py-2 text-[14px] leading-snug text-onaccent shadow-md shadow-spidy-900/40">
        {viaVoice && <span className="mr-1.5 opacity-75" title="Spoken">🎙</span>}
        {text}
      </div>
    </div>
  )
}

function AssistantTurn({ turn, thinking }: { turn: Turn; thinking: boolean }) {
  const showDots = thinking && !turn.parts.some((p) => p.kind === 'text' || p.kind === 'status') && !turn.parts.some((p) => p.kind === 'step' && p.step.status === 'running')
  return (
    <div className="rise flex gap-2.5">
      <div className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg bg-spidy-500/12 text-spidy-500 ring-1 ring-spidy-500/15">
        <Logo size={16} className={thinking ? 'sway sway-fast' : ''} />
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        {groupParts(turn.parts).map((g, i) =>
          g.kind === 'steps' ? (
            <div key={i} className="divide-y divide-white/5 overflow-hidden rounded-xl border border-white/8 bg-white/[0.03]">
              {g.parts.map((p, j) => <PartView key={j} part={p} />)}
            </div>
          ) : (
            <PartView key={i} part={g.part} />
          ),
        )}
        {showDots && (
          <div className="flex items-center gap-1 py-1.5 text-ink-400" aria-label="Spidy is thinking">
            <span className="dot size-1.5 rounded-full bg-current" />
            <span className="dot size-1.5 rounded-full bg-current" />
            <span className="dot size-1.5 rounded-full bg-current" />
          </div>
        )}
        {turn.error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[13px] wrap-anywhere text-red-200">
            {turn.error.message}
            {turn.error.action === 'open_settings' && (
              <button onClick={() => chrome.runtime.openOptionsPage()} className="ml-2 font-medium text-white underline underline-offset-2">
                Open Settings
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

type Group = { kind: 'steps'; parts: Part[] } | { kind: 'one'; part: Part }
function groupParts(parts: Part[]): Group[] {
  const out: Group[] = []
  for (const part of parts) {
    const prev = out[out.length - 1]
    if (part.kind === 'step' && prev?.kind === 'steps') prev.parts.push(part)
    else if (part.kind === 'step') out.push({ kind: 'steps', parts: [part] })
    else out.push({ kind: 'one', part })
  }
  return out
}

function PartView({ part }: { part: Part }) {
  switch (part.kind) {
    case 'text':
      return part.text.trim() ? (
        <div className="md text-[14px] text-ink-100">
          <Markdown
            remarkPlugins={[remarkGfm]}
            // Images are dropped: a hijacked reply could smuggle your data out in an image URL.
            disallowedElements={['img']}
            urlTransform={(url) => (/^(https?:|mailto:)/i.test(url) ? url : '')}
            components={{ a: ({ node: _n, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}
          >
            {part.text}
          </Markdown>
        </div>
      ) : null
    case 'step':
      return <StepRow step={part.step} />
    case 'status':
      return <p className="px-0.5 text-[12px] italic text-ink-400">{part.text}</p>
    case 'confirm':
      return <ConfirmCard part={part} />
  }
}

function ConfirmCard({ part }: { part: Extract<Part, { kind: 'confirm' }> }) {
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (part.answer) return
    // Bring keyboard and screen-reader users to the card, unless they are in the middle of typing.
    // The card takes the focus, not a button, so a stray Enter or Space can never approve anything.
    const typing = document.activeElement instanceof HTMLTextAreaElement && document.activeElement.value
    if (!typing) card.current?.focus()
  }, [])
  const answer = (allow: boolean) => {
    if (card.current?.contains(document.activeElement)) document.querySelector<HTMLElement>('textarea')?.focus()
    useStore.getState().answerConfirm(part.id, allow)
    send({ type: 'confirm', id: part.id, allow })
  }
  return (
    <div ref={card} tabIndex={part.answer ? undefined : -1} className={`${part.answer ? '' : 'attn'} rise rounded-xl border border-amber-400/30 bg-gradient-to-b from-amber-400/10 to-amber-400/[0.04] wrap-anywhere p-3.5 shadow-lg shadow-black/20`} role="alertdialog" aria-label="Spidy needs your approval" aria-describedby={`why-${part.id}`}>
      <p className="flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wider text-amber-300">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 2 20h20L12 3ZM12 10v5M12 18h.01" /></svg>
        Approval needed
      </p>
      <div id={`why-${part.id}`}>
        <p className="mt-1 text-[14px] font-medium text-white">{part.title}</p>
        <p className="mt-0.5 text-[12.5px] text-ink-400">{part.detail}</p>
      </div>
      {part.answer ? (
        <p className={`mt-2 text-[12.5px] font-medium ${part.answer === 'allowed' ? 'text-emerald-400' : 'text-ink-400'}`}>
          {part.answer === 'allowed' ? 'You allowed this.' : 'You denied this.'}
        </p>
      ) : (
        <div className="mt-2.5 flex gap-2">
          <button onClick={() => answer(true)} className="rounded-lg bg-amber-400 px-4 py-1.5 text-[13px] font-semibold text-ink-950 shadow-sm transition-colors hover:bg-amber-500 active:scale-95">
            Allow
          </button>
          <button onClick={() => answer(false)} className="rounded-lg border border-white/15 px-4 py-1.5 text-[13px] font-medium text-ink-200 transition-colors hover:bg-white/8 active:scale-95">
            Deny
          </button>
        </div>
      )}
    </div>
  )
}
