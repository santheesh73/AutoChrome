import { getRoutines, onStorageKey, setRoutines } from '../shared/settings'
import { plainText, reduceTurns, uiKey, type Turn } from '../shared/transcript'
import type { BgToPanel, Routine, TranscriptBroadcast } from '../shared/types'
import { truncate, uid } from '../shared/util'
import { isBusy, runAgent } from './agent'

const ALARM_PREFIX = 'routine:'

/** When a daily routine should next fire, as a timestamp. */
export function nextDailyRun(time: string, now = new Date()): number {
  const [h, m] = time.split(':').map(Number)
  const next = new Date(now)
  next.setHours(h || 0, m || 0, 0, 0)
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1)
  return next.getTime()
}

export async function syncAlarms(): Promise<void> {
  const routines = await getRoutines()
  const existing = (await chrome.alarms.getAll()).filter((a) => a.name.startsWith(ALARM_PREFIX))
  for (const a of existing) await chrome.alarms.clear(a.name)
  for (const r of routines) {
    if (!r.enabled) continue
    const name = ALARM_PREFIX + r.id
    if (r.schedule.kind === 'daily') {
      await chrome.alarms.create(name, { when: nextDailyRun(r.schedule.time), periodInMinutes: 24 * 60 })
    } else if (r.schedule.kind === 'interval') {
      const minutes = Math.max(1, r.schedule.minutes)
      await chrome.alarms.create(name, { delayInMinutes: minutes, periodInMinutes: minutes })
    }
  }
}

async function targetWindow(): Promise<number> {
  const w = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null)
  if (w?.id != null) return w.id
  const created = await chrome.windows.create({ focused: false })
  return created!.id!
}

/** Runs a routine in the background (no panel needed) and notifies the user when it's done. */
export async function runRoutineUnattended(routine: Routine): Promise<void> {
  const windowId = await targetWindow()
  if (isBusy(windowId)) {
    notify(routine, `Skipped "${routine.name}" because Spidy was busy.`)
    return
  }
  const key = uiKey(windowId)
  const stored = (await chrome.storage.session.get(key)) as Record<string, Turn[] | undefined>
  let turns: Turn[] = [...(stored[key] ?? []), { id: uid(), role: 'user', text: `⏰ ${routine.name}`, parts: [], routine: routine.name }]
  let busy = true
  let timer: ReturnType<typeof setTimeout> | undefined

  const publish = () => {
    const msg: TranscriptBroadcast = { type: 'transcript', windowId, turns, busy }
    chrome.runtime.sendMessage(msg).catch(() => {})
    void chrome.storage.session.set({ [key]: turns.slice(-60) })
  }
  const emit = (msg: BgToPanel) => {
    turns = reduceTurns(turns, msg)
    if (msg.type === 'turn_end') busy = false
    clearTimeout(timer)
    timer = setTimeout(publish, msg.type === 'delta' ? 150 : 0)
  }

  const reply = await runAgent({ text: routine.prompt, windowId, emit, routine: routine.name, unattended: true })
  clearTimeout(timer)
  publish()
  const routines = await getRoutines()
  await setRoutines(routines.map((r) => (r.id === routine.id ? { ...r, lastRun: Date.now() } : r)))
  notify(routine, plainText(reply) || 'Done.')
}

function notify(routine: Routine, message: string): void {
  chrome.notifications
    ?.create(`spidy:${routine.id}:${Date.now()}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('public/icons/icon128.png'),
      title: `Spidy · ${routine.name}`,
      message: truncate(message, 250),
      priority: 1,
    })
    .catch(() => {})
}

export function initRoutines(): void {
  chrome.runtime.onInstalled.addListener(() => void syncAlarms())
  chrome.runtime.onStartup.addListener(() => void syncAlarms())
  onStorageKey('routines', () => void syncAlarms())

  chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (!alarm.name.startsWith(ALARM_PREFIX)) return
    const routine = (await getRoutines()).find((r) => r.id === alarm.name.slice(ALARM_PREFIX.length))
    if (!routine?.enabled) return
    if (routine.schedule.kind === 'daily' && routine.schedule.weekdaysOnly) {
      const day = new Date().getDay()
      if (day === 0 || day === 6) return
    }
    await runRoutineUnattended(routine)
  })

  // Clicking a routine notification opens the side panel so the result is right there.
  chrome.notifications?.onClicked.addListener(async () => {
    const w = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null)
    if (w?.id != null) await chrome.sidePanel.open({ windowId: w.id }).catch(() => {})
  })

  // Lets the settings page test a routine exactly as the schedule would run it.
  chrome.runtime.onMessage.addListener((msg: { type?: string; id?: string }, sender, sendResponse) => {
    if (msg?.type !== 'run_routine_now') return
    if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(''))) return
    void getRoutines().then(async (all) => {
      const r = all.find((x) => x.id === msg.id)
      if (r) await runRoutineUnattended(r)
      sendResponse({ ok: !!r })
    })
    return true
  })
}
