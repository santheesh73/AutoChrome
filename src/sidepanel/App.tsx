import { useEffect, useRef, useState } from 'react'
import { hasChatAccess, PROVIDERS } from '../shared/providers'
import { getRoutines, getSettings, onSettingsChanged, onStorageKey } from '../shared/settings'
import { plainText, replyText, uiKey, type Turn } from '../shared/transcript'
import type { Routine, Settings, TranscriptBroadcast } from '../shared/types'
import { Composer, type ComposerHandle } from './components/Composer'
import { Header } from './components/Header'
import { MessageList } from './components/MessageList'
import { send } from './connection'
import { useStore } from './store'
import { speak, stopSpeaking } from './voice'

export function App() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [routines, setRoutinesState] = useState<Routine[]>([])
  const windowId = useStore((s) => s.windowId)
  const busy = useStore((s) => s.busy)
  const composer = useRef<ComposerHandle>(null)
  const settingsRef = useRef<Settings | null>(null)
  settingsRef.current = settings

  useEffect(() => {
    void getSettings().then(setSettings)
    void getRoutines().then(setRoutinesState)
    const a = onSettingsChanged(setSettings)
    const b = onStorageKey<Routine[]>('routines', (r) => setRoutinesState(r ?? []))
    return () => {
      a()
      b()
    }
  }, [])

  // Restore this window's conversation, keep saving it, and follow background routine runs.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let unsub = () => {}
    let removeFlush = () => {}
    let windowIdLocal: number | undefined
    const onBroadcast = (msg: TranscriptBroadcast) => {
      if (msg?.type === 'transcript' && msg.windowId === windowIdLocal) useStore.setState({ turns: msg.turns, busy: msg.busy })
    }
    chrome.runtime.onMessage.addListener(onBroadcast)
    void chrome.windows.getCurrent().then(async (w) => {
      if (w.id == null) return
      windowIdLocal = w.id
      const key = uiKey(w.id)
      const stored = (await chrome.storage.session.get(key)) as Record<string, Turn[] | undefined>
      useStore.getState().hydrate(stored[key] ?? [])
      useStore.setState({ windowId: w.id })
      const flush = () => {
        clearTimeout(timer)
        void chrome.storage.session.set({ [key]: useStore.getState().turns.slice(-60) })
      }
      unsub = useStore.subscribe(() => {
        clearTimeout(timer)
        timer = setTimeout(flush, 300)
      })
      // Closing or reloading the panel within the 300 ms delay must not lose the latest messages.
      window.addEventListener('pagehide', flush)
      removeFlush = () => window.removeEventListener('pagehide', flush)
      // Opened by the "Talk to Spidy" shortcut? Start listening.
      const checkVoice = async () => {
        const { voiceRequest } = (await chrome.storage.session.get('voiceRequest')) as { voiceRequest?: { windowId: number; at: number } }
        if (voiceRequest && voiceRequest.windowId === w.id && Date.now() - voiceRequest.at < 8000) {
          await chrome.storage.session.remove('voiceRequest')
          composer.current?.startVoice()
        }
      }
      void checkVoice()
      chrome.storage.session.onChanged.addListener((c) => c.voiceRequest?.newValue && void checkVoice())
    })
    return () => {
      clearTimeout(timer)
      unsub()
      removeFlush()
      chrome.runtime.onMessage.removeListener(onBroadcast)
    }
  }, [])

  // Read the reply aloud when a turn finishes, if the voice setting says so.
  const wasBusy = useRef(false)
  useEffect(() => {
    if (wasBusy.current && !busy) {
      const turns = useStore.getState().turns
      const last = turns[turns.length - 1]
      const prevUser = [...turns].reverse().find((t) => t.role === 'user')
      const mode = settingsRef.current?.voiceReplies ?? 'voice'
      if (last?.role === 'assistant' && (mode === 'always' || (mode === 'voice' && prevUser?.viaVoice))) speak(plainText(replyText(last)))
    }
    wasBusy.current = busy
  }, [busy])

  const submit = (text: string, viaVoice?: boolean, routine?: string) => {
    if (windowId == null) return
    useStore.getState().addUser(routine ? `⚡ ${routine}` : text, viaVoice)
    send({ type: 'send', text, windowId, viaVoice, routine })
  }

  const newChat = () => {
    if (windowId == null) return
    stopSpeaking()
    send({ type: 'reset', windowId })
    useStore.getState().clear()
  }

  const runRoutine = (r: Routine) => submit(r.prompt, false, r.name)
  const needsKey = settings !== null && !hasChatAccess(settings)

  return (
    <div className="flex h-full flex-col">
      <Header model={settings?.model} provider={settings ? PROVIDERS[settings.provider].label : undefined} onNewChat={newChat} routines={routines} onRunRoutine={runRoutine} busy={busy} />
      {needsKey && (
        <div className="mx-3 mt-3 rounded-xl border border-spidy-500/30 bg-spidy-900/40 p-3 text-[13px]">
          <p className="font-medium text-white">Spidy needs {settings ? `a ${PROVIDERS[settings.provider].label} API key` : 'an API key'}</p>
          <p className="mt-1 text-ink-400">Add your key once in Settings. It stays in this browser and is only sent to the service you chose.</p>
          <button
            onClick={() => chrome.runtime.openOptionsPage()}
            className="mt-2.5 rounded-lg bg-spidy-600 px-3 py-1.5 text-[13px] font-medium text-onaccent hover:bg-spidy-700"
          >
            Open Settings
          </button>
        </div>
      )}
      <MessageList onSuggestion={(t) => submit(t)} routines={routines} onRunRoutine={runRoutine} />
      <Composer ref={composer} wakeWord={!!settings?.wakeWord} onSubmit={(t, v) => submit(t, v)} />
    </div>
  )
}
