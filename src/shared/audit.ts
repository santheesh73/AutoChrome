import type { StepStatus } from './types'

/** A local record of what Spidy did, so you can always check. Never leaves the browser. */
export interface AuditEntry {
  t: number
  tool: string
  label: string
  host: string
  status: StepStatus
  note?: string
}

const KEY = 'audit'
const MAX = 200

export async function getAudit(): Promise<AuditEntry[]> {
  const s = (await chrome.storage.local.get(KEY)) as { audit?: AuditEntry[] }
  return s.audit ?? []
}

let writes = Promise.resolve()

export function appendAudit(entry: AuditEntry): Promise<void> {
  writes = writes.catch(() => {}).then(() => writeEntry(entry))
  return writes
}

async function writeEntry(entry: AuditEntry): Promise<void> {
  const trimmed = { ...entry, label: entry.label.slice(0, 160), note: entry.note?.slice(0, 160) }
  await chrome.storage.local.set({ [KEY]: [...(await getAudit()), trimmed].slice(-MAX) })
}

export async function clearAudit(): Promise<void> {
  await chrome.storage.local.remove(KEY)
}
