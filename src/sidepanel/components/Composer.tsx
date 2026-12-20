import { useEffect, useRef, useState } from 'react'
import { send } from '../connection'
import { useStore } from '../store'

export function Composer({ onSubmit }: { onSubmit: (text: string) => void }) {
  const busy = useStore((s) => s.busy)
  const [text, setText] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 160) + 'px'
  }, [text])

  useEffect(() => ref.current?.focus(), [])

  const submit = () => {
    const t = text.trim()
    if (!t || busy) return
    onSubmit(t)
    setText('')
  }

  return (
    <div className="border-t border-ink-800 bg-ink-900/60 p-3">
      <div className="flex items-end gap-2 rounded-2xl border border-ink-700 bg-ink-850 p-1.5 pl-3.5 transition-colors focus-within:border-ink-500">
        <textarea
          ref={ref}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
          placeholder={busy ? 'Spidy is working…' : 'Ask Spidy to do something…'}
          aria-label="Message Spidy"
          className="max-h-40 flex-1 resize-none bg-transparent py-1.5 text-[14px] text-ink-100 outline-none placeholder:text-ink-500"
        />
        {busy ? (
          <button
            onClick={() => send({ type: 'stop' })}
            title="Stop"
            aria-label="Stop"
            className="grid size-9 shrink-0 place-items-center rounded-xl bg-ink-700 text-white transition-colors hover:bg-ink-600"
          >
            <span className="size-3 rounded-[3px] bg-white" />
          </button>
        ) : (
          <button
            onClick={submit}
            disabled={!text.trim()}
            title="Send"
            aria-label="Send"
            className="grid size-9 shrink-0 place-items-center rounded-xl bg-spidy-500 text-white transition-colors hover:bg-spidy-600 disabled:bg-ink-700 disabled:text-ink-500"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
          </button>
        )}
      </div>
      <p className="mt-1.5 px-1 text-[11px] text-ink-500">Enter to send · Shift+Enter for a new line</p>
    </div>
  )
}
