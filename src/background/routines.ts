import { getRoutines, onStorageKey, setRoutines } from '../shared/settings'
import { plainText, reduceTurns, uiKey, type Turn } from '../shared/transcript'
import type { BgToPanel, Routine, TranscriptBroadcast } from '../shared/types'
import { truncate, uid } from '../shared/util'
import { isBusy, runAgent } from './agent'

const ALARM_PREFIX = 'routine:'
const RETRY_PREFIX = 'retry-routine:'

/** When a daily routine should next fire, as a timestamp. */
export function nextDailyRun(time: string, now = new Date()): number {
  const [h, m] = time.split(':').map(Number)
  const next = new Date(now)
  next.setHours(h || 0, m || 0, 0, 0)
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1)
  return next.getTime()
}

let syncing: Promise<void> = Promise.resolve()
/** Makes the alarms match the saved routines. Alarms whose schedule did not change keep counting down. */
export function syncAlarms(): Promise<void> {
  syncing = syncing.catch(() => {}).then(doSync)
  return syncing
}

async function doSync(): Promise<void> {
  const routines = await getRoutines()
  const existing = new Map((await chrome.alarms.getAll()).filter((a) => a.name.startsWith(ALARM_PREFIX)).map((a) => [a.name, a]))
  for (const r of routines) {
    if (!r.enabled || r.schedule.kind === 'manual') continue
    const name = ALARM_PREFIX + r.id
    const old = existing.get(name)
    existing.delete(name)
    if (r.schedule.kind === 'daily') {
      const when = nextDailyRun(r.schedule.time)
      if (old?.scheduledTime !== when) await chrome.alarms.create(name, { when, periodInMinutes: 24 * 60 })
    } else {
      const minutes = Math.max(1, r.schedule.minutes)
      if (old?.periodInMinutes !== minutes) await chrome.alarms.create(name, { delayInMinutes: minutes, periodInMinutes: minutes })
    }
  }
  // Whatever is left belongs to routines that were deleted, turned off or made manual.
  for (const name of existing.keys()) await chrome.alarms.clear(name)
}

async function targetWindow(): Promise<number> {
  const w = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null)
  if (w?.id != null) return w.id
  const created = await chrome.windows.create({ focused: false })
  return created!.id!
}

let queue: Promise<void> = Promise.resolve()
const queued = new Set<string>()
/** Runs routines one after another: schedules often line up (every 5 and every 10 minutes), and neither should be skipped. */
export function runRoutineUnattended(routine: Routine, scheduled = false): Promise<void> {
  if (queued.has(routine.id)) return queue
  queued.add(routine.id)
  queue = queue
    .then(() => runNow(routine, scheduled))
    .catch((e) => console.error('[Spidy]', e))
    .finally(() => queued.delete(routine.id))
  return queue
}

/** Runs a routine in the background (no panel needed) and notifies the user when it's done. */
async function runNow(routine: Routine, scheduled: boolean): Promise<void> {
  const windowId = await targetWindow()
  if (isBusy(windowId)) {
    if (scheduled) {
      await chrome.alarms.create(RETRY_PREFIX + routine.id, { delayInMinutes: 1 })
      return
    }
    notify(routine, `Skipped "${routine.name}" because Spidy was busy.`)
    return
  }
  if (scheduled) await chrome.alarms.clear(RETRY_PREFIX + routine.id)
  const key = uiKey(windowId)
  const stored = (await chrome.storage.session.get(key)) as Record<string, Turn[] | undefined>
  let turns: Turn[] = [...(stored[key] ?? []), { id: uid(), role: 'user', text: `⏰ ${routine.name}`, parts: [], routine: routine.name }]
  let busy = true
  let timer: ReturnType<typeof setTimeout> | undefined

  let discarded = false
  const publish = () => {
    if (discarded) return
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

  const reply = await runAgent({ text: routine.prompt, windowId, emit, routine: routine.name, unattended: true, onDiscard: () => (discarded = true) })
  clearTimeout(timer)
  publish()
  const routines = await getRoutines()
  await setRoutines(routines.map((r) => (r.id === routine.id ? { ...r, lastRun: Date.now() } : r)))
  if (!discarded) notify(routine, plainText(reply) || 'Done.')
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
    const prefix = alarm.name.startsWith(RETRY_PREFIX) ? RETRY_PREFIX : ALARM_PREFIX
    if (!alarm.name.startsWith(prefix)) return
    const routine = (await getRoutines()).find((r) => r.id === alarm.name.slice(prefix.length))
    if (!routine?.enabled || routine.schedule.kind === 'manual') return
    if (routine.schedule.kind === 'daily' && routine.schedule.weekdaysOnly) {
      const day = new Date().getDay()
      if (day === 0 || day === 6) return
    }
    await runRoutineUnattended(routine, true)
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
