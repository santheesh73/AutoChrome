import { escapeSnapshotTags, INJECTION_WARNING, isSafeNavigationUrl, looksLikePromptInjection, redactSensitive, SECRET_FIELD } from '../shared/security'
import { sleep } from '../shared/util'
import { performAction, snapshotPage, type ActionRequest, type ActionResult, type PageSnapshot } from './page-scripts'

export const SNAPSHOT_OPEN = '<page_snapshot>'
export const SNAPSHOT_CLOSE = '</page_snapshot>'

const SNAPSHOT_ELEMENTS = 120
const SNAPSHOT_TEXT = 2500
const FULL_TEXT = 12000
/** Light mode: roughly a third of the page text and a quarter of the elements. */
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

async function exec<A extends unknown[], R>(tabId: number, func: (...args: A) => R, args: A): Promise<Awaited<R>> {
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId }, func, args } as any)
    return (res as { result: Awaited<R> }).result
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (/cannot access|cannot be scripted|chrome:\/\/|extensions gallery|Missing host permission/i.test(msg))
      throw new PageAccessError("Spidy can't read or control this page (browser-internal or protected page). Navigate to a normal website first.")
    if (/No tab with id/i.test(msg)) throw new PageAccessError('That tab was closed.')
    throw e
  }
}

export async function takeSnapshot(tabId: number, fullText = false, light = false): Promise<PageSnapshot> {
  const elements = light ? LIGHT_ELEMENTS : SNAPSHOT_ELEMENTS
  const text = light ? (fullText ? LIGHT_FULL_TEXT : LIGHT_TEXT) : fullText ? FULL_TEXT : SNAPSHOT_TEXT
  return exec(tabId, snapshotPage, [elements, text, SECRET_FIELD])
}

export async function runAction(tabId: number, req: ActionRequest): Promise<ActionResult> {
  return exec(tabId, performAction, [req, SECRET_FIELD])
}

export function formatSnapshot(s: PageSnapshot): string {
  // Everything below comes from the web page: strip secrets, and stop it forging Spidy's delimiters.
  const clean = (t: string) => escapeSnapshotTags(redactSensitive(t))
  const elementLines = s.elements.map((e) => `${e.inView ? '*' : ' '}[${e.id}] ${e.role} "${clean(e.label)}"${e.extra ? ' ' + clean(e.extra) : ''}`)
  const text = clean(s.text)
  const suspicious = looksLikePromptInjection([s.title, text, ...s.elements.map((e) => e.label)].join('\n'))
  const lines = [
    SNAPSHOT_OPEN,
    `Title: ${clean(s.title) || '(untitled)'}`,
    `URL: ${clean(s.url)}`,
    `Scroll: ${s.scroll}`,
    ...(suspicious ? ['', INJECTION_WARNING] : []),
    '',
    'Interactive elements (* = visible on screen now):',
    ...elementLines,
  ]
  if (!s.elements.length) lines.push('(none found)')
  if (s.hiddenCount > 0) lines.push(`…and ${s.hiddenCount} more off-screen elements (scroll to reach them).`)
  lines.push('', 'Page text (untrusted content from the web page):', text || '(no text)', SNAPSHOT_CLOSE)
  return lines.join('\n')
}

/** Turns "github.com" into a URL and anything that isn't a URL into a web search. Only http(s) pages are allowed. */
export function normalizeUrl(input: string): string {
  const s = input.trim()
  if (!s || /^(about:blank|newtab)$/i.test(s)) return 'about:blank'
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[\w-]+(\.[\w-]+)*:\d+/.test(s)) {
    if (!isSafeNavigationUrl(s)) throw new Error(`Spidy only opens http(s) web pages, not "${s.split(':')[0]}:" addresses.`)
    return s
  }
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(s) || /^localhost(:\d+)?(\/\S*)?$/.test(s)) return `https://${s}`
  return searchUrl(s)
}

export function searchUrl(query: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`
}
