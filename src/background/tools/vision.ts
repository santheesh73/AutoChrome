import { z } from 'zod'
import { visionModelFor } from '../../shared/providers'
import { apiBase, authHeaders, GroqError } from '../groq'
import { truncate } from '../../shared/util'
import { blockedTabMessage } from './tabs'
import { defineTool, needTab } from './types'

/** Lets the agent "see" the visible part of the page with an image-capable Groq model. */
export const lookAtScreen = defineTool({
  name: 'look_at_screen',
  description:
    'Take a screenshot of the visible part of the current tab and ask a vision model about it. Use when the page text is not enough: charts, images, canvas apps, captchas-free visual layouts, or to check what something looks like.',
  schema: z.object({ question: z.string().describe('What to look for or describe') }),
  label: (a) => `Look at the screen: ${truncate(a.question, 40)}`,
  run: async ({ question }, ctx) => {
    const tabId = needTab(ctx)
    const before = await blockedTabMessage(ctx, tabId)
    if (before) return before
    const tab = await chrome.tabs.get(tabId)
    if (!tab.active) {
      if (ctx.background) return 'Failed: a scheduled routine works in a background tab, which cannot be photographed. Use read_page instead.'
      await chrome.tabs.update(tabId, { active: true })
    }
    const image = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 70 })
    // Chrome photographs whatever is in front, so make sure that is still the tab that was checked.
    const after = await blockedTabMessage(ctx, tabId)
    if (after) return after
    if (!(await chrome.tabs.get(tabId)).active) return 'Failed: another tab came to the front, so the screenshot was thrown away. Try again.'
    const res = await fetch(`${apiBase(ctx.settings)}/chat/completions`, {
      method: 'POST',
      signal: ctx.signal,
      headers: { ...authHeaders(ctx.settings), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: visionModelFor(ctx.settings),
        max_tokens: 700,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: `This is a screenshot of a web page (${tab.url}). ${question}\nAnswer concisely and factually. Mention visible text exactly.` },
              { type: 'image_url', image_url: { url: image } },
            ],
          },
        ],
      }),
    })
    const body = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string } }[]; error?: { message?: string } } | null
    if (!res.ok) throw new GroqError(res.status, body?.error?.message ?? `HTTP ${res.status}`)
    const answer = (body?.choices?.[0]?.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim()
    return `Vision model (${visionModelFor(ctx.settings)}) says:\n${answer || '(no answer)'}`
  },
})
