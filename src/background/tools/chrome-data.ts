import { z } from 'zod'
import { truncate } from '../../shared/util'
import { defineTool, needTab } from './types'

export const searchHistory = defineTool({
  name: 'search_history',
  description: "Search the user's browsing history (titles and URLs). Use for questions like 'that article I read yesterday'.",
  schema: z.object({
    query: z.string().describe('Words to look for; empty string lists recent pages'),
    days: z.number().int().min(1).max(90).optional().describe('How far back to look (default 7)'),
    max_results: z.number().int().min(1).max(50).optional(),
  }),
  label: (a) => (a.query ? `Search history: ${truncate(a.query, 40)}` : 'Recent history'),
  run: async ({ query, days, max_results }) => {
    const items = await chrome.history.search({
      text: query,
      startTime: Date.now() - (days ?? 7) * 86_400_000,
      maxResults: max_results ?? 20,
    })
    if (!items.length) return 'No matching pages in history.'
    return items
      .map((h) => `- ${truncate(h.title || '(untitled)', 80)} — ${truncate(h.url ?? '', 100)} (last visit ${new Date(h.lastVisitTime ?? 0).toLocaleString()})`)
      .join('\n')
  },
})

export const searchBookmarks = defineTool({
  name: 'search_bookmarks',
  description: "Search the user's bookmarks by title or URL.",
  schema: z.object({ query: z.string() }),
  label: (a) => `Search bookmarks: ${truncate(a.query, 40)}`,
  run: async ({ query }) => {
    const items = (await chrome.bookmarks.search(query)).filter((b) => b.url).slice(0, 30)
    if (!items.length) return 'No matching bookmarks.'
    return items.map((b) => `- ${truncate(b.title || '(untitled)', 80)} — ${b.url}`).join('\n')
  },
})

export const addBookmark = defineTool({
  name: 'add_bookmark',
  description: 'Bookmark a page. Without a URL, bookmarks the current tab.',
  schema: z.object({ url: z.string().optional(), title: z.string().optional() }),
  label: (a) => `Bookmark ${a.title ? truncate(a.title, 40) : 'this page'}`,
  run: async ({ url, title }, ctx) => {
    let finalUrl = url
    let finalTitle = title
    if (!finalUrl) {
      const tab = await chrome.tabs.get(needTab(ctx))
      finalUrl = tab.url
      finalTitle ??= tab.title
    }
    if (!finalUrl) return 'Failed: no URL to bookmark.'
    const b = await chrome.bookmarks.create({ url: finalUrl, title: finalTitle ?? finalUrl })
    return `Bookmarked "${b.title}" (${b.url}) in "Other bookmarks".`
  },
})
