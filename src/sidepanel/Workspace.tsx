import { useEffect, useState } from 'react'
import type { Checkpoint } from '../background/tasks'
import { replyText, type Turn, uiKey } from '../shared/transcript'
import type { Usage } from '../shared/usage'
import { send } from './connection'
import { downloadReport, transcriptRows } from './export'
import { useStore } from './store'

export type Panel = 'Chat' | 'Library' | 'Workflows' | 'Usage'
interface SavedChat { name: string; turns: Turn[]; at: number }
interface Workflow { name: string; steps: string[] }
interface Props {
  panel: Panel
  windowId: number
  recording: string[] | null
  record: (steps: string[] | null) => void
  openChat: () => void
  replay: (steps: string[]) => void
}

function useLocal<T>(prefix: string) {
  const [items, setItems] = useState<[string, T][]>([])
  useEffect(() => {
    let revision = 0
    const load = async () => {
      const version = ++revision
      const data = await chrome.storage.local.get(null)
      if (version === revision) setItems(Object.entries(data).filter(([key]) => key.startsWith(prefix)) as [string, T][])
    }
    const changed = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (Object.keys(changes).some(key => key.startsWith(prefix))) void load()
    }
    chrome.storage.local.onChanged.addListener(changed)
    void load()
    return () => {
      revision++
      chrome.storage.local.onChanged.removeListener(changed)
    }
  }, [prefix])
  return items
}

export function Workspace({ panel, windowId, recording, record, openChat, replay }: Props) {
  const chats = useLocal<SavedChat>('chat:')
  const backups = useLocal<Checkpoint>('recovery:')
  const workflows = useLocal<Workflow>('workflow:')
  const turns = useStore(s => s.turns)
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState('')
  const [name, setName] = useState('')
  const [script, setScript] = useState(recording?.join('\n---\n') ?? '')
  const steps = script.split(/^---$/m).map(part => part.trim()).filter(Boolean)

  async function action(fn: () => Promise<unknown>, message = '') {
    setNotice('')
    try {
      await fn()
      setNotice(message)
    } catch (e) { setNotice(e instanceof Error ? e.message : String(e)) }
  }

  async function restore(chat: SavedChat) {
    if (turns.length && !confirm('Replace the current chat? Save it first to keep a copy.')) return
    const history = chat.turns.map(turn => ({ role: turn.role, content: turn.text || replyText(turn) })).filter(m => m.content)
    await chrome.storage.session.set({ ['history:' + windowId]: history, [uiKey(windowId)]: chat.turns })
    await chrome.storage.session.remove('task:' + windowId)
    useStore.getState().hydrate(chat.turns)
    openChat()
  }

  function remove(key: string) {
    return <button onClick={() => {
      if (confirm('Delete this saved item?')) void action(() => chrome.storage.local.remove(key))
    }}>Delete</button>
  }

  return <main className="workspace min-h-0 flex-1 overflow-y-auto p-4">
    {notice && <p role="status">{notice}</p>}
    {panel === 'Library' && <>
      <h1>Conversation library</h1>
      {turns.length > 0 && <section>
        <h2>Current chat</h2>
        <p>Save a copy on this device or download a report. Spreadsheets use the first table in the latest reply when available.</p>
        <div className="actions">
          <button className="primary" onClick={() => {
            const title = prompt('Conversation name', turns[0]?.text?.slice(0, 50))?.trim()
            if (title) void action(() => chrome.storage.local.set({ ['chat:' + crypto.randomUUID()]: { name: title, at: Date.now(), turns } }), 'Saved on this device.')
          }}>Save chat</button>
          {(['CSV', 'Excel', 'PDF'] as const).map(format => <button key={format} onClick={() => void action(() => downloadReport(format, turns), 'Download started.')}>{format}</button>)}
        </div>
      </section>}
      {backups.length > 0 && <h2>Recover tasks</h2>}
      {backups.map(([key, task]) => <section key={key}>
        <strong>{task.text}</strong><p>Open the original page first · {task.url ?? 'No page'}</p>
        <div className="actions"><button onClick={() => {
          openChat()
          send({ type: 'send', windowId, resume: true, recoveryId: key, text: '' })
        }}>Recover</button>{remove(key)}</div>
      </section>)}
      <input placeholder="Search saved conversations" value={query} onChange={e => setQuery(e.target.value)} />
      {!chats.length && <p>Saved chats will appear here.</p>}
      {chats.sort((a, b) => b[1].at - a[1].at).filter(([, chat]) =>
        (chat.name + JSON.stringify(transcriptRows(chat.turns))).toLowerCase().includes(query.toLowerCase())
      ).map(([key, chat]) => <section key={key}>
        <strong>{chat.name}</strong>
        <p>{new Date(chat.at).toLocaleString()} · {chat.turns.length} messages</p>
        <div className="actions">
          <button onClick={() => void action(() => restore(chat))}>Open</button>
          <button onClick={() => {
            const title = prompt('Rename conversation', chat.name)?.trim()
            if (title) void action(() => chrome.storage.local.set({ [key]: { ...chat, name: title } }))
          }}>Rename</button>{remove(key)}
        </div>
      </section>)}
    </>}
    {panel === 'Workflows' && <>
      <h1>Workflows</h1>
      <p>Record your chat requests or write steps below. Replay runs each request against the current browser with approval checks.</p>
      <section>
        <div className="actions">
          <button onClick={() => { record([]); openChat() }}>Record requests</button>
          {recording && <button onClick={() => { record(null); setScript('') }}>Discard recording</button>}
        </div>
        <input placeholder="Workflow name" value={name} onChange={e => setName(e.target.value)} />
        <textarea rows={6} placeholder={'Read this page\n---\nList the key dates'} value={script} onChange={e => setScript(e.target.value)} />
        <p>Separate steps with --- on its own line. Use {'{{topic}}'} for a value to enter on replay.</p>
        <button className="primary" disabled={!name.trim() || !steps.length} onClick={() => void action(async () => {
          await chrome.storage.local.set({ [editing || 'workflow:' + crypto.randomUUID()]: { name: name.trim(), steps } })
          record(null)
          setEditing('')
          setScript('')
          setName('')
        }, 'Workflow saved.')}>Save workflow</button>
      </section>
      {workflows.map(([key, flow]) => <section key={key}>
        <h2>{flow.name}</h2>
        <ol className="list-decimal pl-5">{flow.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
        <div className="actions">
          <button className="primary" onClick={() => {
            const pattern = /\{\{([\w -]+)\}\}/g
            const values = new Map<string, string>()
            for (const [, field] of flow.steps.join('\n').matchAll(pattern)) {
              if (values.has(field)) continue
              const value = prompt(field)
              if (!value?.trim()) return
              values.set(field, value.trim())
            }
            replay(flow.steps.map(step => step.replace(pattern, (_, field) => values.get(field)!)))
          }}>Replay</button>
          <button onClick={() => { setName(flow.name); setScript(flow.steps.join('\n---\n')); setEditing(key) }}>Edit</button>
          {remove(key)}
        </div>
      </section>)}
    </>}
    {panel === 'Usage' && <UsageView />}
  </main>
}

function UsageView() {
  const rows = useLocal<Usage[]>('usage')[0]?.[1] ?? []
  const [today, setToday] = useState(true)
  const calls = rows.filter(r => !today || new Date(r.at).toDateString() === new Date().toDateString())
  const total = (key: 'input' | 'output' | 'cost' | 'ms') => calls.reduce((sum, r) => sum + (r[key] ?? 0), 0)
  const priced = calls.filter(r => r.cost != null)
  return <>
    <h1>Model usage</h1>
    <div className="actions">
      <button aria-pressed={today} onClick={() => setToday(true)}>Today</button>
      <button aria-pressed={!today} onClick={() => setToday(false)}>Last 500 calls</button>
    </div>
    <section>
      <h2>{(total('input') + total('output')).toLocaleString()} tokens</h2>
      <p>{total('input').toLocaleString()} input · {total('output').toLocaleString()} output</p>
      <p>{calls.length} chat calls · {calls.filter(r => r.failed).length} failed · {Math.round(total('ms') / (calls.length || 1))} ms average</p>
      <h2>{priced.length ? '$' + total('cost').toFixed(5) : 'Unpriced'}</h2>
      <p>Estimated cost for {priced.length} of {calls.length} calls. Configure USD rates in Settings. Missing token counts use a character estimate.</p>
    </section>
    {Array.from(new Set(calls.map(r => r.provider + '/' + r.model))).map(model => {
      const group = calls.filter(r => r.provider + '/' + r.model === model)
      return <section key={model}>
        <strong>{model}</strong>
        <p>{group.length} calls · {group.reduce((sum, r) => sum + r.input + r.output, 0).toLocaleString()} tokens · {group.filter(r => r.estimated && !r.failed).length} estimated</p>
      </section>
    })}
    {rows.length > 0 && <button onClick={() => { if (confirm('Clear usage history?')) void chrome.storage.local.remove('usage') }}>Clear usage</button>}
  </>
}
