import { useEffect, useRef } from 'react'
import Markdown from 'react-markdown'
import { Logo } from '../../shared/Logo'
import { send } from '../connection'
import type { Routine } from '../../shared/types'
import { useStore, type Part, type Turn } from '../store'
import { StepRow } from './StepRow'

const SUGGESTIONS = [
  'Summarise this page',
  'What tabs do I have open?',
  'Search Google for the best laptops under ₹60,000',
  'Find the contact email on this website',
]

export function MessageList({ onSuggestion, routines, onRunRoutine }: { onSuggestion: (text: string) => void; routines: Routine[]; onRunRoutine: (r: Routine) => void }) {
  const turns = useStore((s) => s.turns)
  const busy = useStore((s) => s.busy)
  const ref = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)

  useEffect(() => {
    const el = ref.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [turns])

  if (!turns.length) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-8 text-center">
        <div className="grid size-16 place-items-center rounded-2xl bg-spidy-500/10 text-spidy-500 ring-1 ring-spidy-500/20">
          <Logo size={40} />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-white">Hi, I'm Spidy</h1>
        <p className="mt-1 max-w-64 text-[13px] text-ink-400">I can read pages, search, click, type and juggle your tabs. What should I do?</p>
        <div className="mt-6 flex w-full max-w-80 flex-col gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              onClick={() => onSuggestion(s)}
              className="rounded-xl border border-ink-700 bg-ink-900 px-3.5 py-2.5 text-left text-[13px] text-ink-200 transition-colors hover:border-ink-600 hover:bg-ink-850 hover:text-white"
            >
              {s}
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
                className="rounded-full border border-spidy-500/30 bg-spidy-900/30 px-3 py-1 text-[12px] text-spidy-400 hover:bg-spidy-900/60"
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
    <div
      ref={ref}
      onScroll={(e) => {
        const el = e.currentTarget
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
      }}
      className="flex-1 space-y-4 overflow-y-auto px-3.5 py-4"
      aria-live="polite"
    >
      {turns.map((t) => (t.role === 'user' ? <UserBubble key={t.id} text={t.text ?? ''} viaVoice={t.viaVoice} /> : <AssistantTurn key={t.id} turn={t} thinking={busy && t === last} />))}
    </div>
  )
}

function UserBubble({ text, viaVoice }: { text: string; viaVoice?: boolean }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-spidy-600 px-3.5 py-2 text-[14px] text-white">
        {viaVoice && <span className="mr-1.5 opacity-75" title="Spoken">🎙</span>}
        {text}
      </div>
    </div>
  )
}

function AssistantTurn({ turn, thinking }: { turn: Turn; thinking: boolean }) {
  const showDots = thinking && !turn.parts.some((p) => p.kind === 'text' || p.kind === 'status') && !turn.parts.some((p) => p.kind === 'step' && p.step.status === 'running')
  return (
    <div className="flex gap-2.5">
      <div className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-spidy-500/12 text-spidy-500">
        <Logo size={16} />
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        {turn.parts.map((p, i) => (
          <PartView key={i} part={p} />
        ))}
        {showDots && (
          <div className="flex items-center gap-1 py-1.5 text-ink-400" aria-label="Spidy is thinking">
            <span className="dot size-1.5 rounded-full bg-current" />
            <span className="dot size-1.5 rounded-full bg-current" />
            <span className="dot size-1.5 rounded-full bg-current" />
          </div>
        )}
        {turn.error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[13px] text-red-200">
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

function PartView({ part }: { part: Part }) {
  switch (part.kind) {
    case 'text':
      return part.text.trim() ? (
        <div className="md text-[14px] text-ink-100">
          <Markdown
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
      return <p className="text-[12px] italic text-ink-400">{part.text}</p>
    case 'confirm':
      return <ConfirmCard part={part} />
  }
}

function ConfirmCard({ part }: { part: Extract<Part, { kind: 'confirm' }> }) {
  const answer = (allow: boolean) => {
    useStore.getState().answerConfirm(part.id, allow)
    send({ type: 'confirm', id: part.id, allow })
  }
  return (
    <div className="rounded-xl border border-amber-400/30 bg-amber-400/8 p-3" role="alertdialog" aria-label="Spidy needs your approval">
      <p className="text-[12px] font-medium uppercase tracking-wide text-amber-300">Approval needed</p>
      <p className="mt-1 text-[14px] font-medium text-white">{part.title}</p>
      <p className="mt-0.5 text-[12.5px] text-ink-400">{part.detail}</p>
      {part.answer ? (
        <p className={`mt-2 text-[12.5px] font-medium ${part.answer === 'allowed' ? 'text-emerald-400' : 'text-ink-400'}`}>
          {part.answer === 'allowed' ? 'You allowed this.' : 'You denied this.'}
        </p>
      ) : (
        <div className="mt-2.5 flex gap-2">
          <button onClick={() => answer(true)} className="rounded-lg bg-amber-400 px-3.5 py-1.5 text-[13px] font-semibold text-ink-950 hover:bg-amber-300">
            Allow
          </button>
          <button onClick={() => answer(false)} className="rounded-lg border border-ink-600 px-3.5 py-1.5 text-[13px] font-medium text-ink-200 hover:bg-ink-800">
            Deny
          </button>
        </div>
      )}
    </div>
  )
}
