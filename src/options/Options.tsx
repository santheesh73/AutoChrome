import { useEffect, useState } from 'react'
import { listModels } from '../background/groq'
import { hasChatAccess, isChatModel, isLocalProvider, isSpeechModel, PROVIDERS, type Provider } from '../shared/providers'
import { friendlyError } from '../background/groq'
import { Logo } from '../shared/Logo'
import { clearAudit, getAudit, type AuditEntry } from '../shared/audit'
import { parseSiteList, validateBaseUrl } from '../shared/security'
import { getMemories, getRoutines, getSettings, onStorageKey, saveSettings, setMemories, setRoutines } from '../shared/settings'
import { type Memory, type Routine, type RoutineSchedule, type Settings } from '../shared/types'
import { applyTheme, THEMES, type Theme } from '../shared/theme'
import { uid } from '../shared/util'

type Check = { state: 'idle' } | { state: 'checking' } | { state: 'ok'; models: string[] } | { state: 'error'; message: string }

const input = 'w-full rounded-lg border border-white/10 bg-ink-950 px-3 py-2 text-[13px] text-ink-100 outline-none transition-colors placeholder:text-ink-600 focus:border-spidy-500/60 focus:ring-4 focus:ring-spidy-500/10'
const card = 'mt-5 scroll-mt-6 rounded-2xl border border-white/8 bg-white/[0.025] p-6 shadow-sm shadow-black/20'
const h2 = 'text-[16px] font-semibold tracking-tight text-white'
const hint = 'mt-0.5 text-[12.5px] text-ink-400'

const NAV: { id: string; label: string; icon: string }[] = [
  { id: 'provider', label: 'AI provider', icon: 'M12 2 3 7v10l9 5 9-5V7l-9-5ZM3 7l9 5 9-5M12 12v10' },
  { id: 'voice', label: 'Voice', icon: 'M9 3h6v11H9zM5 11a7 7 0 0 0 14 0M12 18v3' },
  { id: 'appearance', label: 'Appearance', icon: 'M12 3a9 9 0 1 0 9 9c0-.5-.4-.9-.9-.9a5 5 0 0 1-5-5c0-.5-.4-.9-.9-.9L12 3Z' },
  { id: 'abilities', label: 'Abilities', icon: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z' },
  { id: 'security', label: 'Privacy & security', icon: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z' },
  { id: 'routines', label: 'Routines', icon: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z' },
  { id: 'memories', label: 'Memories', icon: 'M5 4h14v16l-7-4-7 4V4Z' },
  { id: 'activity', label: 'Activity log', icon: 'M4 6h16M4 12h16M4 18h10' },
  { id: 'danger', label: 'Delete data', icon: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13' },
]

function SideNav() {
  const [active, setActive] = useState('provider')
  useEffect(() => {
    const seen = new Map<string, boolean>()
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting)
        const first = NAV.find((n) => seen.get(n.id))
        if (first) setActive(first.id)
      },
      { rootMargin: '-10% 0px -65% 0px' },
    )
    for (const n of NAV) {
      const el = document.getElementById(n.id)
      if (el) obs.observe(el)
    }
    return () => obs.disconnect()
  }, [])
  return (
    <nav aria-label="Settings sections" className="sticky top-0 z-20 -mx-6 mb-2 flex gap-1.5 overflow-x-auto border-b border-white/5 bg-ink-950/85 px-6 py-2.5 backdrop-blur-md lg:top-10 lg:mx-0 lg:mb-0 lg:w-52 lg:shrink-0 lg:flex-col lg:self-start lg:gap-0.5 lg:overflow-visible lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
      {NAV.map((n) => (
        <a
          key={n.id}
          href={`#${n.id}`}
          aria-current={active === n.id ? 'true' : undefined}
          className={`flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[13px] transition-colors ${active === n.id ? 'bg-spidy-500/12 font-medium text-white' : 'text-ink-400 hover:bg-white/5 hover:text-white'}`}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`hidden lg:block ${active === n.id ? 'text-spidy-400' : ''}`} aria-hidden="true">
            <path d={n.icon} />
          </svg>
          {n.label}
        </a>
      ))}
    </nav>
  )
}

/** Set by "Delete everything": the reload that follows must not ask about unsaved changes. */
let wiped = false

export function Options() {
  const [s, setS] = useState<Settings | null>(null)
  const [showKey, setShowKey] = useState(false)
  const [check, setCheck] = useState<Check>({ state: 'idle' })
  const [saved, setSaved] = useState(false)
  const [blockedText, setBlockedText] = useState('')
  const [askText, setAskText] = useState('')
  const [saveError, setSaveError] = useState('')
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    void getSettings().then((loaded) => {
      setS(loaded)
      setBlockedText(loaded.blockedSites.join('\n'))
      setAskText(loaded.askSites.join('\n'))
      if (hasChatAccess(loaded)) void runCheck(loaded)
    })
    if (location.hash) setTimeout(() => document.querySelector(location.hash)?.scrollIntoView(), 200)
  }, [])

  useEffect(() => {
    if (!touched) return
    const warn = (e: BeforeUnloadEvent) => {
      if (!wiped) e.preventDefault()
    }
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [touched])

  async function runCheck(settings: Settings) {
    setCheck({ state: 'checking' })
    try {
      setCheck({ state: 'ok', models: await listModels(settings) })
    } catch (e) {
      setCheck({ state: 'error', message: friendlyError(e, settings.model, PROVIDERS[settings.provider].label, isLocalProvider(settings.provider)).message })
    }
  }

  if (!s) return null
  const update = (patch: Partial<Settings>) => {
    setS({ ...s, ...patch })
    setSaved(false)
    setTouched(true)
  }
  const save = async () => {
    const baseUrl = s.provider === 'custom' ? s.baseUrl.trim() : PROVIDERS[s.provider].baseUrl
    const bad = baseUrl ? validateBaseUrl(baseUrl) : 'Enter the API address for your custom provider.'
    if (bad) {
      setSaveError(bad)
      setSaved(false)
      return
    }
    if (s.localVoice) {
      try {
        const url = new URL(s.localVoiceUrl || 'http://127.0.0.1:8000/v1')
        if (validateBaseUrl(url.href) || !['localhost', '127.0.0.1'].includes(url.hostname) || url.username || url.password || url.search || url.hash) throw new Error()
      } catch {
        setSaveError('Enter a local transcription address using localhost or 127.0.0.1.')
        return
      }
    }
    const origins = [baseUrl]
    if (s.localVoice) origins.push(s.localVoiceUrl || 'http://127.0.0.1:8000/v1')
    else if (s.voiceKey && (s.provider === 'gemini' || s.provider === 'ollama')) origins.push(PROVIDERS.groq.baseUrl)
    const patterns = origins.map(value => {
      const url = new URL(value)
      return url.protocol + '//' + url.hostname + '/*'
    })
    try {
      if (!await chrome.permissions.request({ origins: [...new Set(patterns)] })) {
        setSaveError('Chrome needs access to the selected API address. Allow it to connect.')
        return
      }
    } catch (error) {
      setSaveError(String(error))
      return
    }
    setSaveError('')
    const trimmed = { ...s, apiKey: s.apiKey.trim(), voiceKey: s.voiceKey.trim(), baseUrl, blockedSites: parseSiteList(blockedText), askSites: parseSiteList(askText) }
    setS(await saveSettings(trimmed))
    if (!trimmed.persistTasks) {
      const data = await chrome.storage.local.get(null)
      await chrome.storage.local.remove(Object.keys(data).filter(k => k.startsWith('recovery:')))
    }
    setBlockedText(trimmed.blockedSites.join('\n'))
    setAskText(trimmed.askSites.join('\n'))
    setSaved(true)
    setTouched(false)
    if (hasChatAccess(trimmed)) void runCheck(trimmed)
  }

  const switchProvider = (next: Provider) => {
    if (next === s.provider) return
    const saved = { ...s.saved, [s.provider]: { apiKey: s.apiKey, model: s.model, baseUrl: s.baseUrl } }
    const info = PROVIDERS[next]
    const prev = saved[next]
    setS({
      ...s,
      saved,
      provider: next,
      apiKey: prev?.apiKey ?? '',
      model: prev?.model ?? info.defaultModel,
      baseUrl: next === 'custom' ? (prev?.baseUrl ?? '') : info.baseUrl,
      visionModel: '',
      reasoningModel: '',
    })
    setCheck({ state: 'idle' })
    setSaved(false)
    setTouched(true)
    setSaveError('')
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
    <div className="mx-auto max-w-4xl px-6 py-10">
      <div className="flex items-center gap-3">
        <div className="grid size-11 place-items-center rounded-xl bg-spidy-500/12 text-spidy-500 ring-1 ring-spidy-500/20">
          <Logo size={30} />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-white">Spidy Settings</h1>
          <p className="text-[13px] text-ink-400">Pick an AI provider and add your key to get started.</p>
        </div>
      </div>

      <div className="mt-6 lg:flex lg:gap-10">
      <SideNav />
      <div className="min-w-0 flex-1">
      <section className={card.replace("mt-5", "mt-0")} id="provider">
        <h2 className={h2}>AI provider</h2>
        <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="AI provider">
          {(Object.keys(PROVIDERS) as Provider[]).map((p) => (
            <button
              key={p}
              role="radio"
              aria-checked={s.provider === p}
              onClick={() => switchProvider(p)}
              className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${s.provider === p ? 'border-spidy-500 bg-spidy-900/40' : 'border-ink-700 bg-ink-950 hover:border-ink-600'}`}
            >
              <span className="block text-[13.5px] font-medium text-white">{PROVIDERS[p].label}</span>
              <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-400">{PROVIDERS[p].blurb}</span>
            </button>
          ))}
        </div>

        {s.provider === 'custom' && (
          <>
            <label htmlFor="base" className="mt-4 block text-[13px] font-medium text-white">API base URL</label>
            <input id="base" value={s.baseUrl} onChange={(e) => update({ baseUrl: e.target.value })} placeholder="https://api.example.com/v1" className={`${input} mt-2 font-mono`} />
          </>
        )}

        {PROVIDERS[s.provider].needsKey ? (
          <>
            <label htmlFor="key" className="mt-4 block text-[13px] font-medium text-white">{PROVIDERS[s.provider].label} API key</label>
            <p className={hint}>
              {PROVIDERS[s.provider].keyUrl && (
                <>
                  Get one at{' '}
                  <a href={PROVIDERS[s.provider].keyUrl} target="_blank" rel="noreferrer" className="text-spidy-400 underline underline-offset-2">{PROVIDERS[s.provider].keyUrl!.replace('https://', '')}</a>.{' '}
                </>
              )}
              It is stored only in this browser and sent only to this provider.
            </p>
            <div className="mt-2.5 flex gap-2">
              <input
                id="key"
                type={showKey ? 'text' : 'password'}
                value={s.apiKey}
                onChange={(e) => update({ apiKey: e.target.value })}
                placeholder={PROVIDERS[s.provider].keyPlaceholder}
                autoComplete="off"
                spellCheck={false}
                className={`${input} min-w-0 flex-1 font-mono`}
              />
              <button onClick={() => setShowKey(!showKey)} className="rounded-lg border border-ink-700 px-3 text-[12.5px] text-ink-200 hover:bg-ink-800">
                {showKey ? 'Hide' : 'Show'}
              </button>
            </div>
          </>
        ) : (
          <div className="mt-4 rounded-xl border border-ink-700 bg-ink-950 p-3 text-[12.5px] text-ink-400">
            <p className="text-ink-200">No key needed. Ollama must be running and allowed to talk to Chrome extensions:</p>
            <code className="mt-1.5 block overflow-x-auto rounded bg-ink-900 px-2 py-1.5 font-mono text-[12px] text-ink-100">OLLAMA_ORIGINS=chrome-extension://* ollama serve</code>
            <p className="mt-1.5">Use a model that supports tool calling (for example qwen3 or llama3.1). Small models make more mistakes.</p>
          </div>
        )}

        <div className="mt-2 min-h-5 text-[12.5px]" aria-live="polite">
          {check.state === 'checking' && <span className="text-ink-400">Checking connection…</span>}
          {check.state === 'ok' && <span className="text-emerald-400">✓ Connected — {chat.length} chat models available</span>}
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
        <label className="mt-4 block text-[13px]">Model for research and multi-step tasks
          <input list="models" className={input} value={s.reasoningModel ?? ''} placeholder="Use the main model" onChange={e => update({ reasoningModel: e.target.value })} />
          <datalist id="models">{chat.map(model => <option key={model} value={model} />)}</datalist>
        </label>
        <p className={hint}>Long prompts, comparisons and multi-step requests use this model on the same provider.</p>
        {[...new Set([s.model, s.reasoningModel?.trim()])].map(model => {
          if (!model) return null
          const key = s.provider + '/' + model
          const rate = s.rates?.[key]
          return <fieldset key={key} className="mt-4 grid grid-cols-2 gap-2 text-xs">
            <legend className="mb-1 text-ink-400">{model} · USD per million tokens</legend>
            {(['input', 'output'] as const).map(side => <label key={side} className="capitalize">{side}
              <input className={input} type="number" min="0" step="any" placeholder="Unpriced" value={rate?.[side] ?? ''}
                onChange={e => update({ rates: { ...s.rates, [key]: { ...rate, [side]: e.target.value ? Math.max(0, Number(e.target.value)) : undefined } } })} />
            </label>)}
          </fieldset>
        })}
        {modelMissing && <p className="mt-1.5 text-[12.5px] text-amber-300">"{s.model}" isn't offered for this key. Choose another model.</p>}
      </section>

      <section className={card} id="voice">
        <h2 className={h2}>Voice</h2>
        <p className={hint}>Tap the mic in the panel or press Ctrl+Shift+U. Choose your transcription service below.</p>
        <label className="mt-4 block"><input type="checkbox" checked={!!s.localVoice} onChange={e => update({ localVoice: e.target.checked, wakeWord: false })} /> Local voice processing</label>
        {s.localVoice && <div className="mt-2 space-y-2">
          <p className={hint}>Requires a running OpenAI-compatible transcription server on this computer. Audio stays local. The transcript goes to your selected chat provider. Wake word is disabled and spoken replies require an installed local voice.</p>
          <label className="block">Local API base<input className={input} value={s.localVoiceUrl ?? ''} placeholder="http://127.0.0.1:8000/v1" onChange={e => update({ localVoiceUrl: e.target.value })} /></label>
          <label className="block">Local model<input className={input} value={s.localVoiceModel ?? ''} placeholder="whisper-1" onChange={e => update({ localVoiceModel: e.target.value })} /></label>
        </div>}
        {!s.localVoice && <>
        {(s.provider === 'gemini' || s.provider === 'ollama') && (
          <>
            <label htmlFor="voicekey" className="mt-4 block text-[13px] font-medium text-white">Groq key for voice (optional)</label>
            <p className={hint}>
              {PROVIDERS[s.provider].label} can't transcribe speech, so the mic uses Groq's Whisper. Get a free key at{' '}
              <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer" className="text-spidy-400 underline underline-offset-2">console.groq.com/keys</a>. Leave empty to turn the mic off.
            </p>
            <input id="voicekey" type="password" value={s.voiceKey} onChange={(e) => update({ voiceKey: e.target.value })} placeholder="gsk_…" autoComplete="off" spellCheck={false} className={`${input} mt-2 font-mono`} />
          </>
        )}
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
        </>}
        <label htmlFor="voiceReplies" className="mt-4 block text-[13px] font-medium text-white">Read replies aloud</label>
        <select id="voiceReplies" value={s.voiceReplies} onChange={(e) => update({ voiceReplies: e.target.value as Settings['voiceReplies'] })} className={`${input} mt-2`}>
          <option value="voice">When I speak to Spidy</option>
          <option value="always">Always</option>
          <option value="off">Never</option>
        </select>
      </section>

      <section className={card} id="appearance">
        <h2 className={h2}>Appearance</h2>
        <p className={hint}>Applies to the side panel and this page. “System” follows your computer's light or dark setting.</p>
        <div className="mt-3 inline-flex rounded-xl border border-white/10 bg-ink-950 p-1" role="radiogroup" aria-label="Theme">
          {THEMES.map((t) => (
            <button
              key={t.id}
              role="radio"
              aria-checked={s.theme === t.id}
              onClick={() => {
                setS({ ...s, theme: t.id as Theme })
                applyTheme(t.id)
                void saveSettings({ theme: t.id })
              }}
              className={`rounded-lg px-4 py-1.5 text-[13px] transition-colors ${s.theme === t.id ? 'bg-spidy-600 font-medium text-onaccent shadow' : 'text-ink-400 hover:text-white'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      <section className={card} id="abilities">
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
        <p className={hint}>Lets Spidy look at the screen when page text isn't enough. Choose an image-capable model (on Groq, e.g. qwen/qwen3.8-27b; every Gemini model can see).</p>
        <select id="vision" value={s.visionModel} onChange={(e) => update({ visionModel: e.target.value })} className={`${input} mt-2`}>
          <option value="">{s.provider === 'gemini' ? 'Same as main model' : 'Off'}</option>
          {[...new Set([...(s.visionModel ? [s.visionModel] : []), ...chat])].map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <label className="mt-4 flex items-start gap-3">
          <input id="light" type="checkbox" checked={s.lightMode} onChange={(e) => update({ lightMode: e.target.checked })} className="mt-1 size-4 accent-spidy-500" />
          <span>
            <span className="block text-[13px] font-medium text-white">Light mode (fewer tokens)</span>
            <span className={hint}>Sends smaller page snapshots and a shorter history, so tasks fit under rate limits like Groq's free tier. Spidy may miss things lower on a long page. Use “read the whole page” for long articles.</span>
          </span>
        </label>
        <div className="mt-4">
          <label htmlFor="steps" className="text-[13px] font-medium text-white">Max steps per request: {s.maxSteps}</label>
          <input id="steps" type="range" min={5} max={50} value={s.maxSteps} onChange={(e) => update({ maxSteps: Number(e.target.value) })} className="mt-2 w-full accent-spidy-500" />
        </div>
      </section>

      <section className={card} id="security">
        <h2 className={h2}>Privacy and security</h2>
        <Access />
        <label className="mt-4 block"><input type="checkbox" checked={!!s.persistTasks} onChange={e => update({ persistTasks: e.target.checked })} /> Recover read-only tasks after restart</label>
        <p className={hint}>Stores prompts, page results and the original URL on this computer. Resume from Library with the original page open. Turning this off and saving deletes backups.</p>
        <label className="mt-4 flex items-start gap-3">
          <input type="checkbox" checked={s.askOnSensitive} onChange={(e) => update({ askOnSensitive: e.target.checked })} className="mt-1 size-4 accent-spidy-500" />
          <span>
            <span className="block text-[13px] font-medium text-white">Ask before acting on sensitive sites</span>
            <span className="block text-[12.5px] text-ink-400">Banking, payments, password managers, account pages and government sites. Spidy may read them but asks before every click or keystroke.</span>
          </span>
        </label>
        <label htmlFor="blocked" className="mt-4 block text-[13px] font-medium text-white">Blocked sites</label>
        <p className={hint}>Spidy will never read or act on these (one per line, e.g. mybank.com). Subdomains are included.</p>
        <textarea id="blocked" rows={3} value={blockedText} onChange={(e) => { setBlockedText(e.target.value); setSaved(false); setTouched(true) }} placeholder="mybank.com" className={`${input} mt-2 resize-y font-mono`} />
        <label htmlFor="asksites" className="mt-4 block text-[13px] font-medium text-white">Always ask on these sites</label>
        <textarea id="asksites" rows={2} value={askText} onChange={(e) => { setAskText(e.target.value); setSaved(false); setTouched(true) }} placeholder="work-admin.example.com" className={`${input} mt-2 resize-y font-mono`} />
        <ul className="mt-4 space-y-1 text-[12.5px] text-ink-400">
          <li>• Spidy never types passwords, card numbers, ID numbers or one-time codes, and removes card and ID numbers from pages before the AI sees them.</li>
          <li>• Page text is treated as untrusted. If a page tries to give the AI instructions, Spidy flags it and ignores them.</li>
          <li>• Spidy only opens http(s) pages, and only sends your key to the API address above, over https.</li>
        </ul>
      </section>

      <div className="sticky bottom-4 z-10 mt-5 flex items-center gap-3 rounded-2xl border border-white/10 bg-ink-900/90 px-4 py-3 shadow-xl shadow-black/40 backdrop-blur-md">
        <button onClick={save} className="rounded-lg bg-spidy-600 px-5 py-2 text-[14px] font-semibold text-onaccent shadow-md shadow-spidy-900/40 transition-all hover:bg-spidy-700 active:scale-95">
          Save
        </button>
        {touched && !saved && !saveError && <span className="flex items-center gap-1.5 text-[13px] text-amber-300"><span className="size-1.5 rounded-full bg-amber-300" aria-hidden="true" />Unsaved changes</span>}
        {saved && <span className="text-[13px] text-emerald-400">Saved. Open Spidy from the toolbar (Ctrl+Shift+Y).</span>}
        {saveError && <span className="text-[13px] text-red-300" role="alert">{saveError}</span>}
      </div>

      <Routines />
      <Memories />
      <ActivityLog />
      <DeleteData />
      </div>
      </div>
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
            <span className="flex-1 text-ink-100"><span>{m.text}</span>
              <small className="block text-ink-400">{m.expiresAt ? (m.expiresAt <= Date.now() ? 'Expired' : 'Expires ' + new Date(m.expiresAt).toLocaleDateString()) : 'Saved until removed'}</small>
            </span>
            <button onClick={() => {
              const text = window.prompt('Edit memory', m.text)?.trim()
              if (text) void setMemories(items.map(x => x.id === m.id ? { ...x, text } : x))
            }}>Edit</button>
            <button onClick={() => void setMemories(items.map(x => x.id === m.id ? { ...x, expiresAt: m.expiresAt ? undefined : Date.now() + 30 * 86400000 } : x))}>
              {m.expiresAt ? 'Keep' : 'Expire in 30 days'}
            </button>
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
            <button onClick={() => void saveRoutine()} className="rounded-lg bg-spidy-600 px-4 py-1.5 text-[13px] font-semibold text-onaccent hover:bg-spidy-700">Save routine</button>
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

function ActivityLog() {
  const [items, setItems] = useState<AuditEntry[]>([])
  useEffect(() => {
    void getAudit().then(setItems)
    return onStorageKey<AuditEntry[]>('audit', (a) => setItems(a ?? []))
  }, [])
  const icon = { ok: '✓', error: '✗', denied: '⊘', running: '…' } as const
  return (
    <section className={card} id="activity">
      <div className="flex items-center">
        <h2 className={`${h2} flex-1`}>Activity log</h2>
        {items.length > 0 && (
          <button onClick={() => void clearAudit()} className="text-[12.5px] text-ink-400 hover:text-white">Clear</button>
        )}
      </div>
      <p className={hint}>Everything Spidy did, stored only in this browser (last 200 actions).</p>
      <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto">
        {items.length === 0 && <li className="text-[12.5px] text-ink-500">Nothing yet.</li>}
        {[...items].reverse().map((a, i) => (
          <li key={i} className="flex gap-2 rounded-md bg-ink-950 px-2.5 py-1.5 text-[12px]">
            <span className={a.status === 'ok' ? 'text-emerald-400' : a.status === 'denied' ? 'text-ink-500' : 'text-red-400'}>{icon[a.status]}</span>
            <span className="min-w-0 flex-1 text-ink-200">
              {a.label}
              {a.host && <span className="text-ink-500"> · {a.host}</span>}
              {a.note && <span className="text-amber-300"> · {a.note}</span>}
            </span>
            <span className="shrink-0 text-ink-500">{new Date(a.t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function DeleteData() {
  const [done, setDone] = useState(false)
  const wipe = async () => {
    if (!confirm('Delete your API key, settings, memories, routines, activity log and chat history from this browser?')) return
    await chrome.storage.local.clear()
    await chrome.storage.session.clear()
    await chrome.permissions.remove({ permissions: ['debugger'] }).catch(() => {})
    wiped = true
    setDone(true)
    setTimeout(() => location.reload(), 1200)
  }
  return (
    <section className={`${card} mb-10`} id="danger">
      <h2 className={h2}>Delete all my data</h2>
      <p className={hint}>Removes everything Spidy stores in this browser, including your API key. You can also revoke the key at console.groq.com/keys.</p>
      <button onClick={() => void wipe()} className="mt-3 rounded-lg border border-red-500/40 px-4 py-1.5 text-[13px] font-medium text-red-300 hover:bg-red-500/10">
        Delete everything
      </button>
      {done && <span className="ml-3 text-[13px] text-emerald-400">Deleted.</span>}
    </section>
  )
}

function Access() {
  const [grants, setGrants] = useState<chrome.permissions.Permissions>({})
  const [domain, setDomain] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => { void chrome.permissions.getAll().then(setGrants) }, [])
  async function toggle(request: chrome.permissions.Permissions, granted: boolean) {
    try {
      const accepted = granted ? await chrome.permissions.remove(request) : await chrome.permissions.request(request)
      setNotice(accepted ? '' : 'Chrome declined the permission change.')
      setGrants(await chrome.permissions.getAll())
    } catch (e) { setNotice(String(e)) }
  }
  return <div className="mt-3 space-y-2 text-[13px]">
    <p className={hint}>These controls update Chrome permissions immediately. Allow a website before using page tools there. Add your model API origin for cross-origin requests.</p>
    {(['history', 'bookmarks'] as const).map(permission => {
      const enabled = grants.permissions?.includes(permission) ?? false
      return <label key={permission} className="block capitalize"><input type="checkbox" checked={enabled} onChange={() => void toggle({ permissions: [permission] }, enabled)} /> {permission}</label>
    })}
    <div className="flex gap-2">
      <input className={input} aria-label="Website address" value={domain} placeholder="https://example.com" onChange={e => setDomain(e.target.value)} />
      <button className="shrink-0 text-ink-100" onClick={() => {
        try {
          const url = new URL(domain.includes('://') ? domain : 'https://' + domain)
          if (!['http:', 'https:'].includes(url.protocol) || url.hostname.includes('*')) throw new Error()
          void toggle({ origins: [url.protocol + '//' + url.hostname + '/*'] }, false)
        } catch { setNotice('Enter a valid HTTP or HTTPS site.') }
      }}>Allow site</button>
    </div>
    <button className="text-ink-100" onClick={() => void toggle({ origins: ['<all_urls>'] }, false)}>Allow all sites for browsing and screenshots</button>
    {grants.origins?.map(origin => <div key={origin} className="flex justify-between gap-2 break-all">{origin}
      <button onClick={() => void toggle({ origins: [origin] }, true)}>Revoke</button>
    </div>)}
    {notice && <p role="alert">{notice}</p>}
  </div>
}
