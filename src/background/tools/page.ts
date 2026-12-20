import { z } from 'zod'
import { formatSnapshot, runAction, takeSnapshot, waitForLoad } from '../browser'
import { hasDebuggerPermission, realClick, realInsertText, realKey } from '../debugger-input'
import type { ActionRequest, ActionResult } from '../page-scripts'
import { riskyLabel } from './safety'
import { blockedTabMessage, snapshotText } from './tabs'
import { defineTool, needTab, type ToolContext } from './types'
import { sleep, truncate } from '../../shared/util'

const el = (ctx: ToolContext, id: number) => ctx.elements.get(id)
const named = (ctx: ToolContext, id: number) => {
  const e = el(ctx, id)
  if (!e?.label) return `[${id}]`
  const owner = e.extra.match(/\(for "([^"]+)"\)/)?.[1]
  return `"${truncate(e.label, 40)}"${owner ? ` for "${truncate(owner, 30)}"` : ''}`
}

/** Runs an in-page action, follows a new tab if one opens, waits for loading, and returns a fresh snapshot. */
async function act(ctx: ToolContext, req: ActionRequest): Promise<string> {
  const tabId = needTab(ctx)
  const before = new Set((await chrome.tabs.query({ windowId: ctx.windowId })).map((t) => t.id))
  const result = ctx.settings.realInput && (await hasDebuggerPermission()) ? await realAction(tabId, req) : await runAction(tabId, req)
  if (!result.ok) return `Failed: ${result.message}`

  await sleep(400, ctx.signal)
  let note = ''
  const opened = (await chrome.tabs.query({ windowId: ctx.windowId })).find((t) => !before.has(t.id) && t.openerTabId === tabId)
  if (opened?.id != null) {
    ctx.tabId = opened.id
    await chrome.tabs.update(opened.id, { active: true })
    note = `\nThat opened a new tab (tab ${opened.id}); Spidy switched to it.`
  }
  await waitForLoad(needTab(ctx), ctx.signal)
  return `${result.message}${note}\n\nUpdated page:\n${await snapshotText(ctx)}`
}

/** Same actions, but with trusted mouse/keyboard events from the Chrome debugger. */
async function realAction(tabId: number, req: ActionRequest): Promise<ActionResult> {
  if (req.kind === 'click') {
    const at = await runAction(tabId, { kind: 'locate', id: req.id })
    if (!at.ok || at.x == null || at.y == null) return at
    await realClick(tabId, at.x, at.y)
    return { ok: true, message: `Clicked [${req.id}].` }
  }
  if (req.kind === 'type') {
    const at = await runAction(tabId, { kind: 'prepare_type', id: req.id, clear: req.clear })
    if (!at.ok) return at
    await realInsertText(tabId, req.text ?? '')
    if (req.submit) await realKey(tabId, 'Enter')
    return { ok: true, message: `Typed "${req.text}" into [${req.id}]${req.submit ? ' and pressed Enter' : ''}.` }
  }
  if (req.kind === 'key' && req.key) {
    await realKey(tabId, req.key)
    return { ok: true, message: `Pressed ${req.key}.` }
  }
  return runAction(tabId, req)
}

export const readPage = defineTool({
  name: 'read_page',
  description:
    'Read the current page: returns its title, URL, numbered interactive elements and visible text. Call this before clicking or typing. Set full_text to true to get much more of the page text (for summarising long articles).',
  schema: z.object({ full_text: z.boolean().optional().describe('Return up to ~12k characters of page text') }),
  label: (a) => (a.full_text ? 'Read the whole page' : 'Read page'),
  run: async ({ full_text }, ctx) => {
    const blocked = await blockedTabMessage(ctx, needTab(ctx))
    if (blocked) return blocked
    const snap = await takeSnapshot(needTab(ctx), !!full_text, ctx.settings.lightMode)
    ctx.elements = new Map(snap.elements.map((e) => [e.id, e]))
    return formatSnapshot(snap)
  },
})

export const click = defineTool({
  name: 'click',
  description: 'Click an element by its number from the latest page snapshot.',
  schema: z.object({ element_id: z.number().int() }),
  label: (a, ctx) => `Click ${named(ctx, a.element_id)}`,
  confirm: (a, ctx) => {
    const word = riskyLabel(el(ctx, a.element_id)?.label)
    return word ? `This looks like a "${word}" action, which may be hard to undo.` : null
  },
  run: async ({ element_id }, ctx) => act(ctx, { kind: 'click', id: element_id }),
})

export const typeText = defineTool({
  name: 'type_text',
  description:
    'Type text into a text field by its number. Replaces the existing text unless clear is false. Set submit to true to press Enter afterwards (e.g. to run a search).',
  schema: z.object({
    element_id: z.number().int(),
    text: z.string(),
    submit: z.boolean().optional(),
    clear: z.boolean().optional(),
  }),
  label: (a, ctx) => `Type "${truncate(a.text, 30)}" into ${named(ctx, a.element_id)}${a.submit ? ' + Enter' : ''}`,
  run: async ({ element_id, text, submit, clear }, ctx) => act(ctx, { kind: 'type', id: element_id, text, submit, clear }),
})

export const selectOption = defineTool({
  name: 'select_option',
  description: 'Choose an option in a dropdown (<select>) by its number, matching the option text or value.',
  schema: z.object({ element_id: z.number().int(), value: z.string() }),
  label: (a, ctx) => `Select "${truncate(a.value, 30)}" in ${named(ctx, a.element_id)}`,
  run: async ({ element_id, value }, ctx) => act(ctx, { kind: 'select', id: element_id, value }),
})

export const scroll = defineTool({
  name: 'scroll',
  description: 'Scroll the page up, down, to the top or bottom — or bring a specific element into view by its number.',
  schema: z.object({
    direction: z.enum(['up', 'down', 'top', 'bottom']).optional(),
    element_id: z.number().int().optional(),
  }),
  label: (a, ctx) => (a.element_id != null ? `Scroll to ${named(ctx, a.element_id)}` : `Scroll ${a.direction ?? 'down'}`),
  run: async ({ direction, element_id }, ctx) => act(ctx, { kind: 'scroll', direction: direction ?? 'down', id: element_id }),
})

export const pressKey = defineTool({
  name: 'press_key',
  description: 'Press a key on the focused element, e.g. Enter, Escape, Tab, ArrowDown.',
  schema: z.object({ key: z.string() }),
  label: (a) => `Press ${a.key}`,
  run: async ({ key }, ctx) => act(ctx, { kind: 'key', key }),
})

export const wait = defineTool({
  name: 'wait',
  description: 'Wait a few seconds for a slow page to finish loading, then return a fresh snapshot.',
  schema: z.object({ seconds: z.number().min(0.5).max(10) }),
  label: (a) => `Wait ${a.seconds}s`,
  run: async ({ seconds }, ctx) => {
    await sleep(seconds * 1000, ctx.signal)
    await waitForLoad(needTab(ctx), ctx.signal)
    return snapshotText(ctx)
  },
})
