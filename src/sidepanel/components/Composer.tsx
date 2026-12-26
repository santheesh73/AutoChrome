import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { speechConfig } from '../../shared/providers'
import { getSettings } from '../../shared/settings'
import { send } from '../connection'
import { useStore } from '../store'
import { MicPermissionError, Recorder, startRecording, stopSpeaking, transcribe } from '../voice'
import { chime, WakeListener, wakeSupported } from '../wakeword'

export interface ComposerHandle {
  startVoice: () => void
}

type Mic = { state: 'off' } | { state: 'recording'; level: number } | { state: 'transcribing' }

export const Composer = forwardRef<ComposerHandle, { onSubmit: (text: string, viaVoice?: boolean) => void; wakeWord?: boolean }>(function Composer({ onSubmit, wakeWord }, handle) {
  const busy = useStore((s) => s.busy)
  const windowId = useStore((s) => s.windowId)
  const [text, setText] = useState('')
  const [mic, setMic] = useState<Mic>({ state: 'off' })
  const [notice, setNotice] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)
  const recorder = useRef<Recorder | null>(null)
  const [wakeActive, setWakeActive] = useState(false)
  const wakeHandlers = useRef({ onSubmit, startVoice: () => {} })

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 160) + 'px'
  }, [text])

  useEffect(() => ref.current?.focus(), [])
  useEffect(() => () => recorder.current?.cancel(), [])

  const submit = () => {
    const t = text.trim()
    if (!t || busy) return
    stopSpeaking()
    onSubmit(t)
    setText('')
  }

  const finishVoice = async () => {
    const rec = recorder.current
    if (!rec) return
    recorder.current = null
    setMic({ state: 'transcribing' })
    try {
      const blob = await rec.stop()
      const said = await transcribe(blob, await getSettings())
      if (!said) setNotice("Didn't catch that — try again.")
      else onSubmit(said, true)
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e))
    } finally {
      setMic({ state: 'off' })
    }
  }

  const startVoice = async () => {
    if (busy || recorder.current) return
    setNotice('')
    stopSpeaking()
    const settings = await getSettings()
    if (!settings.localVoice && !speechConfig(settings)) return setNotice('Voice needs a Groq key for speech-to-text. Add it in Settings → Voice.')
    const rec = new Recorder()
    recorder.current = rec
    setMic({ state: 'recording', level: 0 })
    try {
      await startRecording(rec, {
        onLevel: (level) => setMic((m) => (m.state === 'recording' ? { state: 'recording', level } : m)),
        onAutoStop: () => void finishVoice(),
      })
    } catch (e) {
      recorder.current = null
      setMic({ state: 'off' })
      setNotice(e instanceof MicPermissionError ? e.message : `Microphone error: ${e instanceof Error ? e.message : e}`)
    }
  }

  useImperativeHandle(handle, () => ({ startVoice: () => void startVoice() }))
  wakeHandlers.current = { onSubmit, startVoice: () => void startVoice() }

  // "Hey Spidy": listen while idle; pause while recording, transcribing or working.
  useEffect(() => {
    if (!wakeWord || busy || mic.state !== 'off') return
    if (!wakeSupported()) {
      setNotice("Wake word needs Chrome's built-in speech recognition, which isn't available here.")
      return
    }
    const listener = new WakeListener({
      onActive: setWakeActive,
      onWake: (rest) => {
        chime()
        stopSpeaking()
        if (rest) {
          setText('')
          wakeHandlers.current.onSubmit(rest, true)
        } else wakeHandlers.current.startVoice()
      },
      onError: (kind) => {
        setWakeActive(false)
        if (kind === 'permission') {
          setNotice('Allow microphone access in the tab that just opened, then the wake word will work.')
          void chrome.tabs.create({ url: chrome.runtime.getURL('src/permission/index.html') })
        } else if (kind === 'network') setNotice("Chrome's speech recognition can't reach its service right now, so \"Hey Spidy\" is paused. Check your connection.")
        else setNotice("Wake word needs Chrome's built-in speech recognition, which isn't available here.")
      },
    })
    listener.start()
    return () => listener.stop()
  }, [wakeWord, busy, mic.state])

  const toggleMic = () => (mic.state === 'recording' ? void finishVoice() : mic.state === 'off' ? void startVoice() : undefined)

  return (
    <div className="border-t border-white/5 bg-ink-950/60 p-3 pt-2.5 backdrop-blur-md">
      {mic.state !== 'off' && (
        <div className="mb-2 flex items-center gap-2.5 rounded-xl border border-spidy-500/30 bg-spidy-900/30 px-3 py-2 text-[12.5px]" role="status">
          {mic.state === 'recording' ? (
            <>
              <span className="relative flex size-2.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-spidy-400 opacity-60" />
                <span className="relative inline-flex size-2.5 rounded-full bg-spidy-500" />
              </span>
              <span className="text-ink-100">Listening… pause or tap the mic to send</span>
              <span className="ml-auto h-1.5 w-16 overflow-hidden rounded-full bg-ink-700">
                <span className="block h-full rounded-full bg-spidy-400 transition-[width] duration-75" style={{ width: `${Math.round(mic.level * 100)}%` }} />
              </span>
              <button onClick={() => { recorder.current?.cancel(); recorder.current = null; setMic({ state: 'off' }) }} className="text-ink-400 hover:text-white">
                Cancel
              </button>
            </>
          ) : (
            <>
              <span className="size-3 animate-spin rounded-full border-2 border-ink-600 border-t-spidy-400" />
              <span className="text-ink-200">Transcribing…</span>
            </>
          )}
        </div>
      )}
      {notice && (
        <div className="mb-2 flex items-start gap-2 rounded-xl border border-ink-700 bg-ink-850 px-3 py-2 text-[12.5px] text-ink-200">
          <span className="flex-1">{notice}</span>
          <button onClick={() => setNotice('')} className="text-ink-500 hover:text-white" aria-label="Dismiss">✕</button>
        </div>
      )}
      <div className="flex items-end gap-1.5 rounded-2xl border border-white/10 bg-ink-850/80 p-1.5 pl-3.5 shadow-inner shadow-black/20 transition-all focus-within:border-spidy-500/50 focus-within:ring-4 focus-within:ring-spidy-500/10">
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
        {!busy && (
          <button
            onClick={toggleMic}
            disabled={mic.state === 'transcribing'}
            title={mic.state === 'recording' ? 'Stop and send' : 'Talk to Spidy (Ctrl+Shift+U)'}
            aria-label={mic.state === 'recording' ? 'Stop listening' : 'Talk to Spidy'}
            aria-pressed={mic.state === 'recording'}
            className={`grid size-9 shrink-0 place-items-center rounded-xl transition-colors ${
              mic.state === 'recording' ? 'bg-spidy-600 text-onaccent hover:bg-spidy-700' : 'text-ink-400 hover:bg-ink-700 hover:text-white'
            }`}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
          </button>
        )}
        {busy ? (
          <button
            onClick={() => windowId != null && send({ type: 'stop', windowId })}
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
            className="grid size-9 shrink-0 place-items-center rounded-xl bg-spidy-600 text-onaccent transition-all hover:bg-spidy-700 active:scale-95 disabled:bg-ink-700 disabled:text-ink-500"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
          </button>
        )}
      </div>
      <p className="mt-1.5 px-1 text-[10.5px] tracking-wide text-ink-500">
        {wakeWord && wakeActive ? (
          <span className="text-spidy-400">● Listening for “Hey Spidy”</span>
        ) : (
          'Enter to send · Shift+Enter new line · Ctrl+Shift+U to talk'
        )}
      </p>
    </div>
  )
})
