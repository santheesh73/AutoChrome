import { Workspace, type Panel } from './Workspace'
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
  const [panel, setPanel] = useState<Panel>('Chat')
  const [recording, record] = useState<string[] | null>(null)
  const [replay, setReplay] = useState<string[]>([])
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
      if (last?.role === 'assistant' && (mode === 'always' || (mode === 'voice' && prevUser?.viaVoice))) speak(plainText(replyText(last)), settingsRef.current?.localVoice)
    }
    wasBusy.current = busy
  }, [busy])

  const submit = (text: string, viaVoice?: boolean, routine?: string) => {
    if (windowId == null) return
    if (recording && !routine) record([...recording, text])
    useStore.getState().addUser(routine ? `⚡ ${routine}` : text, viaVoice)
    send({ type: 'send', text, windowId, viaVoice, routine })
  }

  useEffect(() => {
    if (busy) setPanel('Chat')
    if (!busy && replay.length) {
      if (!useStore.getState().completed) {
        setReplay([])
        return
      }
      setReplay(replay.slice(1))
      submit(replay[0])
    }
  }, [busy])

  const newChat = () => {
    setReplay([])
    setPanel('Chat')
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
      <nav aria-label="Workspace" className="workspace-tabs">
        {(['Chat', 'Library', 'Workflows', 'Usage'] as const).map(item =>
          <button key={item} disabled={busy || windowId == null} aria-current={panel === item ? 'page' : undefined}
            onClick={() => setPanel(item)}>{item}</button>)}
      </nav>
      {panel !== 'Chat' && windowId != null ? (
        <Workspace key={panel} windowId={windowId} panel={panel} recording={recording} record={record}
          openChat={() => setPanel('Chat')}
          replay={steps => {
            record(null)
            setPanel('Chat')
            setReplay(steps.slice(1))
            submit(steps[0])
          }} />
      ) : <>
      {recording && <button disabled={busy} className="mx-4 mt-2 rounded-lg bg-spidy-900 p-2 text-xs text-spidy-400"
        onClick={() => setPanel('Workflows')}>Finish recording · {recording.length} requests</button>}
      {!!replay.length && <button className="p-2 text-xs text-spidy-400" onClick={() => setReplay([])}>Cancel remaining workflow steps ({replay.length})</button>}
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
      {windowId != null && <TaskProgress windowId={windowId} busy={busy} />}
      <MessageList onSuggestion={(t) => submit(t)} routines={routines} onRunRoutine={runRoutine} />
      <Composer ref={composer} wakeWord={!!settings?.wakeWord && !settings.localVoice} onSubmit={(t, v) => submit(t, v)} />
      </>}
    </div>
  )
}

function TaskProgress({ windowId, busy }: { windowId: number; busy: boolean }) {
  const key = 'task:' + windowId
  const [task, setTask] = useState<import('../background/tasks').Checkpoint>()
  useEffect(() => {
    let current = true
    const changed = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (key in changes) {
        current = false
        setTask(changes[key].newValue as typeof task)
      }
    }
    chrome.storage.session.onChanged.addListener(changed)
    void chrome.storage.session.get(key).then(data => {
      if (current) setTask(data[key] as typeof task)
    })
    return () => {
      current = false
      chrome.storage.session.onChanged.removeListener(changed)
    }
  }, [key])
  if (!task) return null
  return (
    <section className="mx-3 mt-2 max-h-36 overflow-auto rounded-xl border border-ink-800 px-3 py-2 text-xs">
      <div className="flex items-center gap-3">
        <strong className="flex-1">{busy ? 'Working' : task.safe ? 'Paused' : 'Interrupted · check the last action'}</strong>
        {task.safe && (
          <button className="text-spidy-400" onClick={() => send(busy
            ? { type: 'pause', windowId }
            : { type: 'send', windowId, text: '', resume: true })}>
            {busy ? 'Pause' : 'Resume'}
          </button>
        )}
        {!busy && <button onClick={() => {
          if (task.recoveryId) void chrome.storage.local.remove(task.recoveryId)
          void chrome.storage.session.remove(key)
        }}>Dismiss</button>}
      </div>
      {task.plan.length > 0 && <ol className="mt-2 list-decimal space-y-1 pl-4 text-ink-300">
        {task.plan.map((item, index) => <li key={index}>{item}</li>)}
      </ol>}
    </section>
  )
}
