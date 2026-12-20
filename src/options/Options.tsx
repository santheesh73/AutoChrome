import { useEffect, useState } from 'react'
import { isChatModel, isSpeechModel, listModels } from '../background/groq'
import { Logo } from '../shared/Logo'
import { getMemories, getRoutines, getSettings, onStorageKey, saveSettings, setMemories, setRoutines } from '../shared/settings'
import { DEFAULT_SETTINGS, type Memory, type Routine, type RoutineSchedule, type Settings } from '../shared/types'
import { uid } from '../shared/util'

type Check = { state: 'idle' } | { state: 'checking' } | { state: 'ok'; models: string[] } | { state: 'error'; message: string }

const input = 'w-full rounded-lg border border-ink-700 bg-ink-950 px-3 py-2 text-[13px] text-ink-100 outline-none focus:border-ink-500'
const card = 'mt-4 rounded-2xl border border-ink-800 bg-ink-900 p-5'
const h2 = 'text-[15px] font-semibold text-white'
const hint = 'mt-0.5 text-[12.5px] text-ink-400'

export function Options() {
  const [s, setS] = useState<Settings | null>(null)
  const [showKey, setShowKey] = useState(false)
  const [check, setCheck] = useState<Check>({ state: 'idle' })
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    void getSettings().then((loaded) => {
      setS(loaded)
      if (loaded.apiKey) void runCheck(loaded)
    })
    if (location.hash) setTimeout(() => document.querySelector(location.hash)?.scrollIntoView(), 200)
  }, [])

  async function runCheck(settings: Settings) {
    setCheck({ state: 'checking' })
    try {
      setCheck({ state: 'ok', models: await listModels(settings) })
    } catch (e) {
      setCheck({ state: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  }

  if (!s) return null
  const update = (patch: Partial<Settings>) => {
    setS({ ...s, ...patch })
    setSaved(false)
  }
  const save = async () => {
    const trimmed = { ...s, apiKey: s.apiKey.trim(), baseUrl: s.baseUrl.trim() || DEFAULT_SETTINGS.baseUrl }
    setS(await saveSettings(trimmed))
    setSaved(true)
    if (trimmed.apiKey) void runCheck(trimmed)
  }
  const toggleRealInput = async (on: boolean) => {
    // The debugger permission is optional: Chrome asks the user the first time.
    if (on && !(await chrome.permissions.request({ permissions: ['debugger'] }))) return
    if (!on) await chrome.permissions.remove({ permissions: ['debugger'] }).catch(() => {})
    update({ realInput: on })
  }

  const all = check.state === 'ok' ? check.models : []
  const chat = all.filter(isChatModel)
  const speech = all.filter(isSpeechModel)
  const modelMissing = check.state === 'ok' && !chat.includes(s.model)

  return (
    <div className="mx-auto max-w-xl px-6 py-10">
      <div className="flex items-center gap-3">
        <div className="grid size-11 place-items-center rounded-xl bg-spidy-500/12 text-spidy-500 ring-1 ring-spidy-500/20">
          <Logo size={30} />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-white">Spidy Settings</h1>
          <p className="text-[13px] text-ink-400">Your AI agent inside Chrome, powered by Groq.</p>
        </div>
      </div>

      <section className="mt-8 rounded-2xl border border-ink-800 bg-ink-900 p-5">
        <label htmlFor="key" className={h2}>Groq API key</label>
        <p className={hint}>
          Get one at{' '}
          <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer" className="text-spidy-400 underline underline-offset-2">console.groq.com/keys</a>.
          It is stored only in this browser and sent only to Groq.
        </p>
        <div className="mt-2.5 flex gap-2">
          <input
            id="key"
            type={showKey ? 'text' : 'password'}
            value={s.apiKey}
            onChange={(e) => update({ apiKey: e.target.value })}
            placeholder="gsk_…"
            autoComplete="off"
            spellCheck={false}
            className={`${input} min-w-0 flex-1 font-mono`}
          />
          <button onClick={() => setShowKey(!showKey)} className="rounded-lg border border-ink-700 px-3 text-[12.5px] text-ink-200 hover:bg-ink-800">
            {showKey ? 'Hide' : 'Show'}
          </button>
        </div>
        <div className="mt-2 min-h-5 text-[12.5px]">
          {check.state === 'checking' && <span className="text-ink-400">Checking key…</span>}
          {check.state === 'ok' && <span className="text-emerald-400">✓ Key works — {chat.length} chat models available</span>}
          {check.state === 'error' && <span className="text-red-300">✗ {check.message}</span>}
        </div>

        <label htmlFor="model" className="mt-4 block text-[13px] font-medium text-white">Model</label>
        <p className={hint}>A large model with tool calling works best for browsing tasks.</p>
        {chat.length ? (
          <select id="model" value={s.model} onChange={(e) => update({ model: e.target.value })} className={`${input} mt-2.5`}>
            {modelMissing && <option value={s.model}>{s.model} (not available)</option>}
            {chat.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        ) : (
          <input id="model" value={s.model} onChange={(e) => update({ model: e.target.value })} className={`${input} mt-2.5 font-mono`} />
        )}
        {modelMissing && <p className="mt-1.5 text-[12.5px] text-amber-300">"{s.model}" isn't offered for this key. Choose another model.</p>}
      </section>

      <section className={card}>
        <h2 className={h2}>Voice</h2>
        <p className={hint}>Tap the mic in the panel or press Ctrl+Shift+U. Speech is transcribed by Groq Whisper.</p>
        <label htmlFor="stt" className="mt-4 block text-[13px] font-medium text-white">Speech-to-text model</label>
        <select id="stt" value={s.sttModel} onChange={(e) => update({ sttModel: e.target.value })} className={`${input} mt-2`}>
          {[...new Set([s.sttModel, ...(speech.length ? speech : ['whisper-large-v3-turbo', 'whisper-large-v3'])])].map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>
        <label className="mt-4 flex items-start gap-3">
          <input type="checkbox" checked={s.wakeWord} onChange={(e) => update({ wakeWord: e.target.checked })} className="mt-1 size-4 accent-spidy-500" />
          <span>
            <span className="block text-[13px] font-medium text-white">Wake word: say "Hey Spidy"</span>
            <span className="block text-[12.5px] text-ink-400">
              Spidy listens for its name while the side panel is open, then starts listening for your request (or acts on it if you say it in the same breath, e.g. "Hey Spidy, what tabs do I have open?").
              Uses Chrome's built-in speech recognition, which sends audio to Google while it listens. Chrome can't open the panel by voice, so open it first.
            </span>
          </span>
        </label>
        <label htmlFor="voiceReplies" className="mt-4 block text-[13px] font-medium text-white">Read replies aloud</label>
        <select id="voiceReplies" value={s.voiceReplies} onChange={(e) => update({ voiceReplies: e.target.value as Settings['voiceReplies'] })} className={`${input} mt-2`}>
          <option value="voice">When I speak to Spidy</option>
          <option value="always">Always</option>
          <option value="off">Never</option>
        </select>
      </section>

      <section className={card}>
        <h2 className={h2}>Abilities and safety</h2>
        <label className="mt-4 flex items-start gap-3">
          <input type="checkbox" checked={s.confirmRisky} onChange={(e) => update({ confirmRisky: e.target.checked })} className="mt-1 size-4 accent-spidy-500" />
          <span>
            <span className="block text-[13px] font-medium text-white">Ask before risky actions</span>
            <span className="block text-[12.5px] text-ink-400">Buying, sending, posting, deleting, submitting. Strongly recommended.</span>
          </span>
        </label>
        <label className="mt-4 flex items-start gap-3">
          <input type="checkbox" checked={s.realInput} onChange={(e) => void toggleRealInput(e.target.checked)} className="mt-1 size-4 accent-spidy-500" />
          <span>
            <span className="block text-[13px] font-medium text-white">Real mouse and keyboard input</span>
            <span className="block text-[12.5px] text-ink-400">
              For sites that ignore Spidy's clicks or typing. Uses Chrome's debugger, so Chrome shows a "Spidy started debugging this browser" bar while it works.
            </span>
          </span>
        </label>
        <label htmlFor="vision" className="mt-4 block text-[13px] font-medium text-white">Vision model (screenshots)</label>
        <p className={hint}>Lets Spidy look at the screen when page text isn't enough. Choose an image-capable model, e.g. qwen/qwen3.8-27b.</p>
        <select id="vision" value={s.visionModel} onChange={(e) => update({ visionModel: e.target.value })} className={`${input} mt-2`}>
          <option value="">Off</option>
          {[...new Set([...(s.visionModel ? [s.visionModel] : []), ...chat])].map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <div className="mt-4">
          <label htmlFor="steps" className="text-[13px] font-medium text-white">Max steps per request: {s.maxSteps}</label>
          <input id="steps" type="range" min={5} max={50} value={s.maxSteps} onChange={(e) => update({ maxSteps: Number(e.target.value) })} className="mt-2 w-full accent-spidy-500" />
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-[12.5px] text-ink-400 hover:text-ink-200">Advanced</summary>
          <label htmlFor="base" className="mt-3 block text-[13px] font-medium text-white">API base URL</label>
          <input id="base" value={s.baseUrl} onChange={(e) => update({ baseUrl: e.target.value })} className={`${input} mt-2 font-mono`} />
        </details>
      </section>

      <div className="sticky bottom-0 -mx-6 mt-5 flex items-center gap-3 border-t border-ink-800 bg-ink-950/90 px-6 py-3 backdrop-blur">
        <button onClick={save} className="rounded-lg bg-spidy-500 px-5 py-2 text-[14px] font-semibold text-white hover:bg-spidy-600">
          Save
        </button>
        {saved && <span className="text-[13px] text-emerald-400">Saved. Open Spidy from the toolbar (Ctrl+Shift+Y).</span>}
      </div>

      <Routines />
      <Memories />
    </div>
  )
}

function Memories() {
  const [items, setItems] = useState<Memory[]>([])
  const [draft, setDraft] = useState('')
  useEffect(() => {
    void getMemories().then(setItems)
    return onStorageKey<Memory[]>('memories', (m) => setItems(m ?? []))
  }, [])
  const add = async () => {
    const text = draft.trim()
    if (!text) return
    await setMemories([...items, { id: uid(), text, createdAt: Date.now() }])
    setDraft('')
  }
  return (
    <section className={card} id="memories">
      <h2 className={h2}>Memories</h2>
      <p className={hint}>Facts Spidy remembers about you across chats. Say "remember that…" in the panel, or add them here. Never store passwords.</p>
      <ul className="mt-3 space-y-1.5">
        {items.length === 0 && <li className="text-[12.5px] text-ink-500">Nothing remembered yet.</li>}
        {items.map((m) => (
          <li key={m.id} className="flex items-start gap-2 rounded-lg border border-ink-800 bg-ink-950 px-3 py-2 text-[13px]">
            <span className="flex-1 text-ink-100">{m.text}</span>
            <button onClick={() => void setMemories(items.filter((x) => x.id !== m.id))} className="text-[12px] text-ink-500 hover:text-red-300" aria-label={`Forget ${m.text}`}>
              Forget
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} placeholder="e.g. My name is Asha and I live in Chennai" className={`${input} flex-1`} />
        <button onClick={() => void add()} className="rounded-lg border border-ink-700 px-3 text-[12.5px] text-ink-200 hover:bg-ink-800">Add</button>
      </div>
    </section>
  )
}

const emptyRoutine = (): Routine => ({ id: uid(), name: '', prompt: '', schedule: { kind: 'manual' }, enabled: true })

function describe(s: RoutineSchedule): string {
  if (s.kind === 'daily') return `Every ${s.weekdaysOnly ? 'weekday' : 'day'} at ${s.time}`
  if (s.kind === 'interval') return s.minutes % 60 === 0 ? `Every ${s.minutes / 60} hour(s)` : `Every ${s.minutes} minutes`
  return 'Run from the panel'
}

function Routines() {
  const [items, setItems] = useState<Routine[]>([])
  const [editing, setEditing] = useState<Routine | null>(null)
  const [running, setRunning] = useState<string | null>(null)
  useEffect(() => {
    void getRoutines().then(setItems)
    return onStorageKey<Routine[]>('routines', (r) => setItems(r ?? []))
  }, [])

  const saveRoutine = async () => {
    if (!editing || !editing.name.trim() || !editing.prompt.trim()) return
    const r = { ...editing, name: editing.name.trim(), prompt: editing.prompt.trim() }
    await setRoutines(items.some((x) => x.id === r.id) ? items.map((x) => (x.id === r.id ? r : x)) : [...items, r])
    setEditing(null)
  }
  const runNow = async (r: Routine) => {
    setRunning(r.id)
    await chrome.runtime.sendMessage({ type: 'run_routine_now', id: r.id }).catch(() => {})
    setRunning(null)
  }

  return (
    <section className={card} id="routines">
      <div className="flex items-center">
        <h2 className={`${h2} flex-1`}>Routines</h2>
        {!editing && (
          <button onClick={() => setEditing(emptyRoutine())} className="rounded-lg bg-ink-800 px-3 py-1.5 text-[12.5px] text-white hover:bg-ink-700">
            + New routine
          </button>
        )}
      </div>
      <p className={hint}>Saved prompts you can run from the panel's ⚡ menu, or on a schedule. Scheduled runs happen in the background and notify you when done; anything that needs approval is skipped.</p>

      {editing && (
        <div className="mt-3 space-y-3 rounded-xl border border-ink-700 bg-ink-950 p-4">
          <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="Name, e.g. Morning briefing" aria-label="Routine name" className={input} />
          <textarea
            value={editing.prompt}
            onChange={(e) => setEditing({ ...editing, prompt: e.target.value })}
            rows={3}
            placeholder="What should Spidy do? e.g. Open news.ycombinator.com and summarise the top 5 stories"
            aria-label="Routine prompt"
            className={`${input} resize-y`}
          />
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <select
              aria-label="Schedule"
              value={editing.schedule.kind}
              onChange={(e) => {
                const kind = e.target.value as RoutineSchedule['kind']
                setEditing({ ...editing, schedule: kind === 'daily' ? { kind, time: '09:00' } : kind === 'interval' ? { kind, minutes: 60 } : { kind } })
              }}
              className={`${input} w-auto`}
            >
              <option value="manual">Manual only</option>
              <option value="daily">Daily at…</option>
              <option value="interval">Every…</option>
            </select>
            {editing.schedule.kind === 'daily' && (
              <>
                <input type="time" aria-label="Time" value={editing.schedule.time} onChange={(e) => setEditing({ ...editing, schedule: { ...(editing.schedule as { kind: 'daily'; time: string }), time: e.target.value } })} className={`${input} w-auto`} />
                <label className="flex items-center gap-1.5 text-ink-200">
                  <input type="checkbox" className="accent-spidy-500" checked={!!editing.schedule.weekdaysOnly} onChange={(e) => setEditing({ ...editing, schedule: { ...(editing.schedule as { kind: 'daily'; time: string }), weekdaysOnly: e.target.checked } })} />
                  Weekdays only
                </label>
              </>
            )}
            {editing.schedule.kind === 'interval' && (
              <select aria-label="Interval" value={editing.schedule.minutes} onChange={(e) => setEditing({ ...editing, schedule: { kind: 'interval', minutes: Number(e.target.value) } })} className={`${input} w-auto`}>
                {[15, 30, 60, 120, 240, 480].map((m) => <option key={m} value={m}>{m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? 's' : ''}`}</option>)}
              </select>
            )}
          </div>
          <div className="flex gap-2">
            <button onClick={() => void saveRoutine()} className="rounded-lg bg-spidy-500 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-spidy-600">Save routine</button>
            <button onClick={() => setEditing(null)} className="rounded-lg border border-ink-700 px-4 py-1.5 text-[13px] text-ink-200 hover:bg-ink-800">Cancel</button>
          </div>
        </div>
      )}

      <ul className="mt-3 space-y-2">
        {items.length === 0 && !editing && <li className="text-[12.5px] text-ink-500">No routines yet.</li>}
        {items.map((r) => (
          <li key={r.id} className="rounded-lg border border-ink-800 bg-ink-950 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <span className="flex-1 text-[13.5px] font-medium text-white">⚡ {r.name}</span>
              <label className="flex items-center gap-1 text-[12px] text-ink-400" title="Enable schedule">
                <input type="checkbox" className="accent-spidy-500" checked={r.enabled} onChange={(e) => void setRoutines(items.map((x) => (x.id === r.id ? { ...x, enabled: e.target.checked } : x)))} />
                On
              </label>
            </div>
            <p className="mt-0.5 text-[12.5px] text-ink-400">{r.prompt}</p>
            <div className="mt-1.5 flex items-center gap-3 text-[12px]">
              <span className="text-ink-500">{describe(r.schedule)}{r.lastRun ? ` · last run ${new Date(r.lastRun).toLocaleString()}` : ''}</span>
              <span className="flex-1" />
              <button onClick={() => void runNow(r)} disabled={running === r.id} className="text-spidy-400 hover:underline disabled:opacity-50">{running === r.id ? 'Running…' : 'Run now'}</button>
              <button onClick={() => setEditing(r)} className="text-ink-300 hover:underline">Edit</button>
              <button onClick={() => void setRoutines(items.filter((x) => x.id !== r.id))} className="text-ink-500 hover:text-red-300">Delete</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
