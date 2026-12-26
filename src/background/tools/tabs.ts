import { z } from 'zod'
import { elementMap, formatSnapshot, normalizeUrl, searchUrl, takeSnapshot, waitForLoad } from '../browser'
import { hostOf, siteRule, type SiteRule } from '../../shared/security'
import { defineTool, isUsersTab, needTab, type ToolContext } from './types'
import { truncate } from '../../shared/util'

export const blockedMessage = (host: string) =>
  `BLOCKED: "${host}" is on the user's blocked-sites list. Spidy must not read or act on it. Tell the user, and do not try another way to reach it.`

export function ruleFor(ctx: ToolContext, url: string | undefined): SiteRule {
  return siteRule(url, ctx.settings)
}

/** Refuses to read a tab that is (or redirected to) a blocked site. */
export async function blockedTabMessage(ctx: ToolContext, tabId: number): Promise<string | null> {
  const tab = await chrome.tabs.get(tabId).catch(() => null)
  if (ruleFor(ctx, tab?.url) === 'blocked') return blockedMessage(hostOf(tab?.url))
  if (tab?.url && /^https?:/.test(tab.url)) {
    const url = new URL(tab.url)
    const origin = url.protocol + '//' + url.hostname + '/*'
    if (!await chrome.permissions.contains({ origins: [origin] })) {
      return 'Refused: allow ' + url.hostname + ' in Settings → Privacy and security before using page tools.'
    }
  }
  return null
}

export async function snapshotText(ctx: ToolContext): Promise<string> {
  const tabId = needTab(ctx)
  const blocked = await blockedTabMessage(ctx, tabId)
  if (blocked) return blocked
  const snap = await takeSnapshot(tabId, { light: ctx.settings.lightMode, skipFrame: (url) => ruleFor(ctx, url) === 'blocked' })
  ctx.elements = elementMap(snap)
  return formatSnapshot(snap)
}

async function goTo(ctx: ToolContext, url: string): Promise<string> {
  if (ctx.tabId == null || isUsersTab(ctx)) {
    // Scheduled runs never navigate a tab the user has open: they load the page in a background tab.
    const tab = await chrome.tabs.create({ windowId: ctx.windowId, url, active: !ctx.background })
    ctx.tabId = tab.id ?? null
    if (tab.id != null) {
      ctx.background?.own.add(tab.id)
      ctx.background?.scratch.add(tab.id)
    }
  } else {
    await chrome.tabs.update(ctx.tabId, ctx.background ? { url } : { url, active: true })
  }
  await waitForLoad(needTab(ctx), ctx.signal)
  return snapshotText(ctx)
}

export const listTabs = defineTool({
  name: 'list_tabs',
  description: 'List the open tabs in this browser window with their ids, titles and URLs.',
  schema: z.object({}),
  label: () => 'List open tabs',
  run: async (_args, ctx) => {
    const tabs = await chrome.tabs.query({ windowId: ctx.windowId })
    const own = chrome.runtime.getURL('')
    const lines = tabs
      .filter((t) => !t.url?.startsWith(own))
      .map((t) => `[tab ${t.id}]${t.id === ctx.tabId ? ' (current)' : ''} ${ruleFor(ctx, t.url) === 'blocked' ? '(a site the user blocked)' : `${truncate(t.title ?? '', 70)} — ${truncate(t.url ?? '', 90)}`}`)
    return lines.length ? lines.join('\n') : 'No tabs are open.'
  },
})

export const openTab = defineTool({
  name: 'open_tab',
  description: 'Open a URL in a new tab and make it the current tab. Accepts full URLs, bare domains like "youtube.com", or search text.',
  schema: z.object({ url: z.string().describe('URL, domain, or search text') }),
  label: (a) => `Open new tab: ${truncate(a.url, 50)}`,
  run: async ({ url }, ctx) => {
    const tab = await chrome.tabs.create({ windowId: ctx.windowId, url: normalizeUrl(url), active: !ctx.background })
    ctx.tabId = tab.id ?? null
    if (tab.id != null) ctx.background?.own.add(tab.id)
    await waitForLoad(needTab(ctx), ctx.signal)
    const blocked = await blockedTabMessage(ctx, needTab(ctx))
    if (blocked) return blocked
    const t = await chrome.tabs.get(needTab(ctx))
    return `Opened tab ${t.id}: "${t.title}" (${t.url}). It is now the current tab. Call read_page to interact with it.`
  },
})

export const closeTabs = defineTool({
  name: 'close_tabs',
  description: 'Close one or more tabs by id (get ids from list_tabs).',
  schema: z.object({ tab_ids: z.array(z.number().int()).min(1) }),
  label: (a) => `Close ${a.tab_ids.length} tab${a.tab_ids.length > 1 ? 's' : ''}`,
  confirm: (a) => (a.tab_ids.length >= 4 ? `Close ${a.tab_ids.length} tabs at once` : null),
  run: async ({ tab_ids }, ctx) => {
    if (tab_ids.some((id) => isUsersTab(ctx, id))) return 'Refused: a scheduled routine may only close tabs it opened itself.'
    await chrome.tabs.remove(tab_ids)
    const remaining = await chrome.tabs.query({})
    if (remaining.some(tab => tab.id != null && tab_ids.includes(tab.id))) return 'Failed: some tabs are still open.'
    if (ctx.tabId != null && tab_ids.includes(ctx.tabId)) {
      const [active] = await chrome.tabs.query({ windowId: ctx.windowId, active: true })
      ctx.tabId = active?.id ?? null
    }
    return `Closed ${tab_ids.length} tab(s).`
  },
})

export const switchTab = defineTool({
  name: 'switch_tab',
  description: 'Switch to an existing tab by id and make it the current tab.',
  schema: z.object({ tab_id: z.number().int() }),
  label: (a) => `Switch to tab ${a.tab_id}`,
  run: async ({ tab_id }, ctx) => {
    const tab = ctx.background ? await chrome.tabs.get(tab_id) : await chrome.tabs.update(tab_id, { active: true })
    if (!ctx.background && !tab?.active) return 'Failed: the requested tab did not become active.'
    ctx.tabId = tab_id
    const blocked = await blockedTabMessage(ctx, tab_id)
    if (blocked) return blocked
    return `Switched to tab ${tab_id}: "${tab?.title}" (${tab?.url}). Call read_page to see it.`
  },
})

export const navigate = defineTool({
  name: 'navigate',
  description: 'Load a URL in the current tab. Accepts full URLs, bare domains, or search text. Returns a snapshot of the new page.',
  schema: z.object({ url: z.string() }),
  label: (a) => `Go to ${truncate(a.url, 50)}`,
  run: async ({ url }, ctx) => goTo(ctx, normalizeUrl(url)),
})

export const webSearch = defineTool({
  name: 'web_search',
  description: 'Search the web with Google in the current tab. Returns a snapshot of the results page.',
  schema: z.object({ query: z.string() }),
  label: (a) => `Search: ${truncate(a.query, 50)}`,
  run: async ({ query }, ctx) => goTo(ctx, searchUrl(query)),
})

export const goBack = defineTool({
  name: 'go_back',
  description: 'Go back to the previous page in the current tab.',
  schema: z.object({}),
  label: () => 'Go back',
  run: async (_a, ctx) => {
    await chrome.tabs.goBack(needTab(ctx))
    await waitForLoad(needTab(ctx), ctx.signal)
    return snapshotText(ctx)
  },
})

export const reload = defineTool({
  name: 'reload',
  description: 'Reload the current tab.',
  schema: z.object({}),
  label: () => 'Reload page',
  run: async (_a, ctx) => {
    await chrome.tabs.reload(needTab(ctx))
    await waitForLoad(needTab(ctx), ctx.signal)
    return snapshotText(ctx)
  },
})

