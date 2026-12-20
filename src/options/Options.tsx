import { useEffect, useState } from 'react'
import { listModels } from '../background/groq'
import { Logo } from '../shared/Logo'
import { getSettings, saveSettings } from '../shared/settings'
import { DEFAULT_SETTINGS, type Settings } from '../shared/types'

type Check = { state: 'idle' } | { state: 'checking' } | { state: 'ok'; models: string[] } | { state: 'error'; message: string }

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
  }, [])

  async function runCheck(settings: Settings) {
    setCheck({ state: 'checking' })
    try {
      const models = await listModels(settings)
      setCheck({ state: 'ok', models })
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

  const models = check.state === 'ok' ? check.models : []
  const modelMissing = check.state === 'ok' && !models.includes(s.model)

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
        <label htmlFor="key" className="text-[13px] font-medium text-white">Groq API key</label>
        <p className="mt-0.5 text-[12.5px] text-ink-400">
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
            className="min-w-0 flex-1 rounded-lg border border-ink-700 bg-ink-950 px-3 py-2 font-mono text-[13px] text-ink-100 outline-none focus:border-ink-500"
          />
          <button onClick={() => setShowKey(!showKey)} className="rounded-lg border border-ink-700 px-3 text-[12.5px] text-ink-200 hover:bg-ink-800">
            {showKey ? 'Hide' : 'Show'}
          </button>
        </div>
        <div className="mt-2 min-h-5 text-[12.5px]">
          {check.state === 'checking' && <span className="text-ink-400">Checking key…</span>}
          {check.state === 'ok' && <span className="text-emerald-400">✓ Key works — {check.models.length} models available</span>}
          {check.state === 'error' && <span className="text-red-300">✗ {check.message}</span>}
        </div>

        <label htmlFor="model" className="mt-4 block text-[13px] font-medium text-white">Model</label>
        <p className="mt-0.5 text-[12.5px] text-ink-400">A large model with tool calling works best for browsing tasks.</p>
        {models.length ? (
          <select
            id="model"
            value={s.model}
            onChange={(e) => update({ model: e.target.value })}
            className="mt-2.5 w-full rounded-lg border border-ink-700 bg-ink-950 px-3 py-2 text-[13px] text-ink-100 outline-none focus:border-ink-500"
          >
            {modelMissing && <option value={s.model}>{s.model} (not available)</option>}
            {models.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        ) : (
          <input
            id="model"
            value={s.model}
            onChange={(e) => update({ model: e.target.value })}
            className="mt-2.5 w-full rounded-lg border border-ink-700 bg-ink-950 px-3 py-2 font-mono text-[13px] text-ink-100 outline-none focus:border-ink-500"
          />
        )}
        {modelMissing && <p className="mt-1.5 text-[12.5px] text-amber-300">"{s.model}" isn't offered for this key. Choose another model.</p>}
      </section>

      <section className="mt-4 space-y-4 rounded-2xl border border-ink-800 bg-ink-900 p-5">
        <label className="flex items-start gap-3">
          <input type="checkbox" checked={s.confirmRisky} onChange={(e) => update({ confirmRisky: e.target.checked })} className="mt-1 size-4 accent-spidy-500" />
          <span>
            <span className="block text-[13px] font-medium text-white">Ask before risky actions</span>
            <span className="block text-[12.5px] text-ink-400">Buying, sending, posting, deleting, submitting. Strongly recommended.</span>
          </span>
        </label>
        <div>
          <label htmlFor="steps" className="text-[13px] font-medium text-white">Max steps per request: {s.maxSteps}</label>
          <input id="steps" type="range" min={5} max={50} value={s.maxSteps} onChange={(e) => update({ maxSteps: Number(e.target.value) })} className="mt-2 w-full accent-spidy-500" />
        </div>
        <details>
          <summary className="cursor-pointer text-[12.5px] text-ink-400 hover:text-ink-200">Advanced</summary>
          <label htmlFor="base" className="mt-3 block text-[13px] font-medium text-white">API base URL</label>
          <input
            id="base"
            value={s.baseUrl}
            onChange={(e) => update({ baseUrl: e.target.value })}
            className="mt-2 w-full rounded-lg border border-ink-700 bg-ink-950 px-3 py-2 font-mono text-[13px] text-ink-100 outline-none focus:border-ink-500"
          />
        </details>
      </section>

      <div className="mt-5 flex items-center gap-3">
        <button onClick={save} className="rounded-lg bg-spidy-500 px-5 py-2 text-[14px] font-semibold text-white hover:bg-spidy-600">
          Save
        </button>
        {saved && <span className="text-[13px] text-emerald-400">Saved. Open Spidy from the toolbar (Ctrl+Shift+Y).</span>}
      </div>
    </div>
  )
}
