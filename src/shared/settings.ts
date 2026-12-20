import { inferProvider } from './providers'
import { DEFAULT_SETTINGS, type Memory, type Routine, type Settings } from './types'

/** Fills in defaults, and works out the provider for settings saved before providers existed. */
export function withDefaults(stored: Partial<Settings> | undefined): Settings {
  const s = { ...DEFAULT_SETTINGS, ...(stored ?? {}) }
  if (!stored?.provider) s.provider = inferProvider(s.baseUrl)
  return s
}

export async function getSettings(): Promise<Settings> {
  const stored = (await chrome.storage.local.get('settings')) as { settings?: Partial<Settings> }
  return withDefaults(stored.settings)
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch }
  await chrome.storage.local.set({ settings: next })
  return next
}

export function onSettingsChanged(cb: (s: Settings) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && changes.settings) cb(withDefaults(changes.settings.newValue as Partial<Settings>))
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}

// ---- Memories (facts Spidy keeps about the user) ----

export async function getMemories(): Promise<Memory[]> {
  const s = (await chrome.storage.local.get('memories')) as { memories?: Memory[] }
  return s.memories ?? []
}

export async function setMemories(memories: Memory[]): Promise<void> {
  await chrome.storage.local.set({ memories })
}

// ---- Routines (saved prompts, optionally scheduled) ----

export async function getRoutines(): Promise<Routine[]> {
  const s = (await chrome.storage.local.get('routines')) as { routines?: Routine[] }
  return s.routines ?? []
}

export async function setRoutines(routines: Routine[]): Promise<void> {
  await chrome.storage.local.set({ routines })
}

export function onStorageKey<T>(key: string, cb: (value: T | undefined) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && key in changes) cb(changes[key].newValue as T | undefined)
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}
