import { useEffect, useState } from 'react'
import { getSettings, onSettingsChanged } from '../shared/settings'
import type { Settings } from '../shared/types'
import { Composer } from './components/Composer'
import { Header } from './components/Header'
import { MessageList } from './components/MessageList'
import { send } from './connection'
import { useStore, type Turn } from './store'

const uiKey = (windowId: number) => `ui:${windowId}`

export function App() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const windowId = useStore((s) => s.windowId)

  useEffect(() => {
    void getSettings().then(setSettings)
    return onSettingsChanged(setSettings)
  }, [])

  // Restore this window's conversation, then keep saving it while the panel is open.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let unsub = () => {}
    void chrome.windows.getCurrent().then(async (w) => {
      if (w.id == null) return
      const key = uiKey(w.id)
      const stored = (await chrome.storage.session.get(key)) as Record<string, Turn[] | undefined>
      useStore.getState().hydrate(stored[key] ?? [])
      useStore.setState({ windowId: w.id })
      unsub = useStore.subscribe((s) => {
        clearTimeout(timer)
        timer = setTimeout(() => void chrome.storage.session.set({ [key]: s.turns.slice(-60) }), 300)
      })
    })
    return () => {
      clearTimeout(timer)
      unsub()
    }
  }, [])

  const submit = (text: string) => {
    if (windowId == null) return
    useStore.getState().addUser(text)
    send({ type: 'send', text, windowId })
  }

  const newChat = () => {
    if (windowId == null) return
    send({ type: 'reset', windowId })
    useStore.getState().clear()
  }

  const needsKey = settings !== null && !settings.apiKey

  return (
    <div className="flex h-full flex-col">
      <Header model={settings?.model} onNewChat={newChat} />
      {needsKey && (
        <div className="mx-3 mt-3 rounded-xl border border-spidy-500/30 bg-spidy-900/40 p-3 text-[13px]">
          <p className="font-medium text-white">Spidy needs a Groq API key</p>
          <p className="mt-1 text-ink-400">Add your key once in Settings. It stays in this browser and is only sent to Groq.</p>
          <button
            onClick={() => chrome.runtime.openOptionsPage()}
            className="mt-2.5 rounded-lg bg-spidy-500 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-spidy-600"
          >
            Open Settings
          </button>
        </div>
      )}
      <MessageList onSuggestion={submit} />
      <Composer onSubmit={submit} />
    </div>
  )
}
