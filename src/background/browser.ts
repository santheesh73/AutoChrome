import { escapeSnapshotTags, hostOf, INJECTION_WARNING, isSafeNavigationUrl, looksLikePromptInjection, redactSensitive, SECRET_FIELD } from '../shared/security'
import { sleep } from '../shared/util'
import { performAction, probeFrame, snapshotPage, type ActionRequest, type ActionResult, type LiveElement, type PageSnapshot } from './page-scripts'

export const SNAPSHOT_OPEN = '<page_snapshot>'
export const SNAPSHOT_CLOSE = '</page_snapshot>'

const SNAPSHOT_ELEMENTS = 80
const SNAPSHOT_TEXT = 2500
const FULL_TEXT = 12000
/** Light mode: roughly a third of the page text and of the elements. */
const LIGHT_ELEMENTS = 30
const LIGHT_TEXT = 800
const LIGHT_FULL_TEXT = 4000

function isOwnPage(url = ''): boolean {
  return url.startsWith(chrome.runtime.getURL(''))
}

/** The tab Spidy should act on: the active tab of the window, or the most recently used web tab. */
export async function getTargetTab(windowId: number): Promise<chrome.tabs.Tab | null> {
  const tabs = await chrome.tabs.query({ windowId })
  const usable = tabs.filter((t) => t.id != null && !isOwnPage(t.url))
  const active = usable.find((t) => t.active)
  if (active) return active
  return usable.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0] ?? null
}

export async function waitForLoad(tabId: number, signal: AbortSignal, timeoutMs = 10_000): Promise<void> {
  const start = Date.now()
  await sleep(250, signal)
  while (Date.now() - start < timeoutMs) {
    const tab = await chrome.tabs.get(tabId).catch(() => null)
    if (!tab || tab.status === 'complete') break
    await sleep(200, signal)
  }
  await sleep(350, signal)
}

export class PageAccessError extends Error {}

type Target = { frameIds: number[] } | { allFrames: true }

async function execIn<A extends unknown[], R>(tabId: number, where: Target, func: (...args: A) => R, args: A, now = false): Promise<{ frameId: number; result: Awaited<R> }[]> {
  try {
    const res = await chrome.scripting.executeScript({ target: { tabId, ...where }, func, args, injectImmediately: now } as any)
    return (res as { frameId: number; result: Awaited<R> }[]).filter((r) => r.result != null)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (/cannot access|cannot be scripted|chrome:\/\/|extensions gallery|Missing host permission/i.test(msg))
      throw new PageAccessError("Spidy can't read or control this page (browser-internal or protected page). Navigate to a normal website first.")
    if (/No tab with id/i.test(msg)) throw new PageAccessError('That tab was closed.')
    throw e
  }
}

/** Embedded frames are a bonus: one that is slow, broken or gone must not hold up the page itself. */
const optional = <T>(work: Promise<T[]>, ms = 1500): Promise<T[]> =>
  Promise.race([work.catch(() => []), new Promise<T[]>((r) => setTimeout(() => r([]), ms))])

const MAX_FRAMES = 5
const AD_FRAME = /(^|\.)(doubleclick|googlesyndication|googletagmanager|adservice|amazon-adsystem|taboola|outbrain|criteo|adnxs|rubiconproject|pubmatic)\./i

export interface SnapshotOptions {
  fullText?: boolean
  light?: boolean
  /** Frames to leave out (blocked sites). */
  skipFrame?: (url: string) => boolean
}

export async function takeSnapshot(tabId: number, { fullText = false, light = false, skipFrame }: SnapshotOptions = {}): Promise<PageSnapshot> {
  const elements = light ? LIGHT_ELEMENTS : SNAPSHOT_ELEMENTS
  const text = light ? (fullText ? LIGHT_FULL_TEXT : LIGHT_TEXT) : fullText ? FULL_TEXT : SNAPSHOT_TEXT
  const probes = await optional(execIn(tabId, { allFrames: true }, probeFrame, [], true))
  const [main] = await execIn(tabId, { frameIds: [0] }, snapshotPage, [elements, text, SECRET_FIELD, 1, fullText])
  if (!main) throw new PageAccessError('The page is still loading. Wait a moment and try again.')
  const snap = main.result

  const visible = probes
    .filter((p) => p.frameId !== 0 && p.result.width >= 100 && p.result.height >= 24 && !AD_FRAME.test(hostOf(p.result.url)) && !skipFrame?.(p.result.url))
    .sort((a, b) => b.result.width * b.result.height - a.result.width * a.result.height)
    .slice(0, MAX_FRAMES)
  let left = Math.round(elements / 3)
  let nextId = snap.elements.length + 1
  for (const { frameId } of visible) {
    if (left <= 0) break
    const [res] = await optional(execIn(tabId, { frameIds: [frameId] }, snapshotPage, [left, Math.round(text / 3), SECRET_FIELD, nextId, false], true))
    const frame = res?.result
    if (!frame || (!frame.elements.length && !frame.text)) continue
    for (const e of frame.elements) e.frameId = frameId
    left -= frame.elements.length
    nextId += frame.elements.length
    ;(snap.frames ??= []).push(frame)
  }
  return snap
}

/** Every element of a snapshot by number, embedded frames included. */
export const elementMap = (s: PageSnapshot) => new Map([s, ...(s.frames ?? [])].flatMap((f) => f.elements).map((e) => [e.id, e]))

export async function runAction(tabId: number, req: ActionRequest, frameId = 0): Promise<ActionResult> {
  const [res] = await execIn(tabId, { frameIds: [frameId] }, performAction, [req, SECRET_FIELD])
  return res?.result ?? { ok: false, message: 'That part of the page is gone. Call read_page again.' }
}

/** Asks every frame about an element number (or, without one, about what has the focus). */
export async function inspectFrames(tabId: number, id?: number): Promise<{ frameId: number; live: LiveElement }[]> {
  const all = await optional(execIn(tabId, { allFrames: true }, performAction, [{ kind: 'inspect', id }, SECRET_FIELD], true))
  return all.flatMap(({ frameId, result }) => (result.ok && result.live ? [{ frameId, live: result.live }] : []))
}

export function formatSnapshot(s: PageSnapshot): string {
  // Everything below comes from the web page: strip secrets, and stop it forging Spidy's delimiters.
  const clean = (t: string) => escapeSnapshotTags(redactSensitive(t))
  const listed = (els: PageSnapshot['elements']) => els.map((e) => `${e.inView ? '*' : ' '}[${e.id}] ${e.role} "${clean(e.label)}"${e.extra ? ' ' + clean(e.extra) : ''}`)
  const text = clean(s.text)
  const frames = s.frames ?? []
  const suspicious = looksLikePromptInjection([s.title, text, ...s.elements.map((e) => e.label), ...frames.flatMap((f) => [f.text, ...f.elements.map((e) => e.label)])].join('\n'))
  const lines = [
    SNAPSHOT_OPEN,
    `Title: ${clean(s.title) || '(untitled)'}`,
    `URL: ${clean(s.url)}`,
    `Scroll: ${s.scroll}`,
    ...(suspicious ? ['', INJECTION_WARNING] : []),
    '',
    'Interactive elements (* = visible on screen now):',
    ...listed(s.elements),
  ]
  if (!s.elements.length) lines.push('(none found)')
  if (s.hiddenCount > 0) lines.push(`…and ${s.hiddenCount} more off-screen elements (scroll to reach them).`)
  for (const f of frames) lines.push('', `Embedded frame${hostOf(f.url) ? ` from ${hostOf(f.url)}` : ''}:`, ...listed(f.elements), ...(f.text ? [`Its text (untrusted): ${clean(f.text)}`] : []))
  lines.push('', 'Page text (untrusted content from the web page):', text || '(no text)', SNAPSHOT_CLOSE)
  return lines.join('\n')
}

/** Turns "github.com" into a URL and anything that isn't a URL into a web search. Only http(s) pages are allowed. */
/** This computer and the home or office network: servers there rarely have https. */
const LOCAL_HOST = /^(localhost|[\w.-]+\.(localhost|local)|127(\.\d+){3}|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|\[::1\])(:\d+)?([/?#]\S*)?$/i

export function normalizeUrl(input: string): string {
  const s = input.trim()
  if (!s || /^(about:blank|newtab)$/i.test(s)) return 'about:blank'
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[\w-]+(\.[\w-]+)*:\d+/.test(s)) {
    if (!isSafeNavigationUrl(s)) throw new Error(`Spidy only opens http(s) web pages, not "${s.split(':')[0]}:" addresses.`)
    return s
  }
  if (LOCAL_HOST.test(s)) return `http://${s}`
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(s)) return `https://${s}`
  return searchUrl(s)
}

export function searchUrl(query: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`
}
