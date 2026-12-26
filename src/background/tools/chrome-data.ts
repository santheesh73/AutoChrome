import { z } from 'zod'
import { truncate } from '../../shared/util'
import { isSafeNavigationUrl } from '../../shared/security'
import { blockedTabMessage, ruleFor } from './tabs'
import { defineTool, needTab, type ToolContext } from './types'

/** Leaves out pages on sites the user blocked, and says so without naming them. */
function hideBlocked<T extends { url?: string }>(ctx: ToolContext, items: T[]): { items: T[]; note: string } {
  const shown = items.filter((i) => ruleFor(ctx, i.url) !== 'blocked')
  const n = items.length - shown.length
  return { items: shown, note: n ? `\n(${n} more on sites the user blocked: not shown)` : '' }
}

export const searchHistory = defineTool({
  name: 'search_history',
  description: "Search the user's browsing history (titles and URLs). Use for questions like 'that article I read yesterday'.",
  schema: z.object({
    query: z.string().describe('Words to look for; empty string lists recent pages'),
    days: z.number().int().min(1).max(90).optional().describe('How far back to look (default 7)'),
    max_results: z.number().int().min(1).max(50).optional(),
  }),
  label: (a) => (a.query ? `Search history: ${truncate(a.query, 40)}` : 'Recent history'),
  run: async ({ query, days, max_results }, ctx) => {
    if (!chrome.history) return 'Refused: enable History in Settings → Privacy and security.'
    const found = await chrome.history.search({
      text: query,
      startTime: Date.now() - (days ?? 7) * 86_400_000,
      maxResults: max_results ?? 20,
    })
    const { items, note } = hideBlocked(ctx, found)
    if (!items.length) return 'No matching pages in history.' + note
    return items
      .map((h) => `- ${truncate(h.title || '(untitled)', 80)} — ${truncate(h.url ?? '', 100)} (last visit ${new Date(h.lastVisitTime ?? 0).toLocaleString()})`)
      .join('\n') + note
  },
})

export const searchBookmarks = defineTool({
  name: 'search_bookmarks',
  description: "Search the user's bookmarks by title or URL.",
  schema: z.object({ query: z.string() }),
  label: (a) => `Search bookmarks: ${truncate(a.query, 40)}`,
  run: async ({ query }, ctx) => {
    if (!chrome.bookmarks) return 'Refused: enable Bookmarks in Settings → Privacy and security.'
    const { items, note } = hideBlocked(ctx, (await chrome.bookmarks.search(query)).filter((b) => b.url).slice(0, 30))
    if (!items.length) return 'No matching bookmarks.' + note
    return items.map((b) => `- ${truncate(b.title || '(untitled)', 80)} — ${b.url}`).join('\n') + note
  },
})

export const addBookmark = defineTool({
  name: 'add_bookmark',
  description: 'Bookmark a page. Without a URL, bookmarks the current tab.',
  schema: z.object({ url: z.string().optional(), title: z.string().optional() }),
  label: (a) => `Bookmark ${a.title ? truncate(a.title, 40) : 'this page'}`,
  run: async ({ url, title }, ctx) => {
    if (!chrome.bookmarks) return 'Refused: enable Bookmarks in Settings → Privacy and security.'
    let finalUrl = url?.trim()
    if (finalUrl && !/^[a-z][\w+.-]*:/i.test(finalUrl)) finalUrl = `https://${finalUrl}`
    if (finalUrl && !isSafeNavigationUrl(finalUrl)) return 'Failed: Spidy only bookmarks web pages (http or https addresses).'
    let finalTitle = title
    if (!finalUrl) {
      const blocked = await blockedTabMessage(ctx, needTab(ctx))
      if (blocked) return blocked
      const tab = await chrome.tabs.get(needTab(ctx))
      finalUrl = tab.url
      finalTitle ??= tab.title
    }
    if (!finalUrl) return 'Failed: no URL to bookmark.'
    const b = await chrome.bookmarks.create({ url: finalUrl, title: finalTitle ?? finalUrl })
    const [saved] = await chrome.bookmarks.get(b.id)
    if (!saved || saved.url !== b.url) return 'Failed: could not verify the saved bookmark. Check bookmarks before trying again.'
    return `Bookmarked "${b.title}" (${b.url}) in "Other bookmarks".`
  },
})
