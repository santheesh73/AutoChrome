import { z } from 'zod'
import { elementMap, formatSnapshot, inspectFrames, runAction, takeSnapshot, waitForLoad } from '../browser'
import { detachTab, hasDebuggerPermission, realClick, realInsertText, realKey } from '../debugger-input'
import type { ActionRequest, ActionResult } from '../page-scripts'
import { clickRisk, enterRisk } from './safety'
import { blockedTabMessage, ruleFor, snapshotText } from './tabs'
import { defineTool, needTab, type ToolContext } from './types'
import { sleep, truncate } from '../../shared/util'

const el = (ctx: ToolContext, id: number) => ctx.elements.get(id)
const named = (ctx: ToolContext, id: number) => {
  const e = el(ctx, id)
  if (!e?.label) return `[${id}]`
  const owner = e.extra.match(/\(for "([^"]+)"\)/)?.[1]
  return `"${truncate(e.label, 40)}"${owner ? ` for "${truncate(owner, 30)}"` : ''}`
}

/** Reads the target from the live page, so labels and approvals never rely on an old snapshot. */
async function inspect(ctx: ToolContext, id?: number): Promise<void> {
  ctx.live = undefined
  const tabId = needTab(ctx)
  const cached = id == null ? 0 : ctx.elements.get(id) && (ctx.elements.get(id)!.frameId ?? 0)
  if (cached != null) {
    const res = await runAction(tabId, { kind: 'inspect', id }, cached)
    ctx.live = res.ok ? res.live : undefined
    ctx.liveFrame = cached
  }
  // Not known (Spidy was restarted), or the focus is inside a frame: ask all of them.
  if (cached == null || ctx.live?.kind === 'frame') {
    const hits = (await inspectFrames(tabId, id)).filter((h) => id != null || (h.frameId !== 0 && h.live.kind !== 'none' && h.live.kind !== 'frame'))
    const hit = hits.length === 1 ? hits[0] : id == null ? hits.find((h) => h.frameId === ctx.lastFrame) : undefined
    if (hit) {
      ctx.live = hit.live
      ctx.liveFrame = hit.frameId
    }
  }
  if (!ctx.live) return // the element is gone: the action itself reports that
  if (id == null) return
  const known = ctx.elements.get(id)
  const same = known && ctx.live!.texts.some((t) => t.startsWith(known.label.replace(/…$/, '')))
  if (!same && ctx.live.texts.length) ctx.elements.set(id, { id, role: known?.role ?? ctx.live.role, label: ctx.live.texts[0], extra: '', inView: true, frameId: ctx.liveFrame || undefined })
}

const ENTER = /^(enter|return|numpadenter|\r|\n|\r\n)$/i
const keyName = (key: string) => (ENTER.test(key) ? 'Enter' : key)

/** Runs an in-page action, follows a new tab if one opens, waits for loading, and returns a fresh snapshot. */
async function act(ctx: ToolContext, req: ActionRequest): Promise<string> {
  const tabId = needTab(ctx)
  const tabsBefore = await chrome.tabs.query({ windowId: ctx.windowId })
  const before = new Set(tabsBefore.map((t) => t.id))
  const frame = (req.kind === 'scroll' ? req.id != null && ctx.elements.get(req.id)?.frameId : ctx.liveFrame) || 0
  // Real input needs screen coordinates, which aren't known inside an embedded frame.
  const result = !frame && ctx.settings.realInput && (await hasDebuggerPermission()) ? await realAction(tabId, req).finally(() => detachTab(tabId)) : await runAction(tabId, req, frame)
  ctx.lastFrame = frame
  if (!result.ok) return `Failed: ${result.message}`

  await sleep(400, ctx.signal)
  let note = ''
  const opened = (await chrome.tabs.query({ windowId: ctx.windowId })).find((t) => !before.has(t.id) && t.openerTabId === tabId)
  if (opened?.id != null) {
    ctx.tabId = opened.id
    if (ctx.background) {
      ctx.background.own.add(opened.id)
      ctx.background.scratch.add(opened.id)
      const front = tabsBefore.find((t) => t.active)?.id
      if (opened.active && front != null) await chrome.tabs.update(front, { active: true })
    } else await chrome.tabs.update(opened.id, { active: true })
    note = `\nThat opened a new tab (tab ${opened.id}); Spidy switched to it.`
  }
  await waitForLoad(needTab(ctx), ctx.signal)
  return `${result.message}${note}\n\nUpdated page:\n${await snapshotText(ctx)}`
}

/** Same actions, but with trusted mouse/keyboard events from the Chrome debugger. */
async function realAction(tabId: number, req: ActionRequest): Promise<ActionResult> {
  if (req.kind === 'click') {
    const at = await runAction(tabId, { kind: 'locate', id: req.id, expect: req.expect })
    if (!at.ok || at.x == null || at.y == null) return at
    await realClick(tabId, at.x, at.y)
    return { ok: true, message: `Clicked [${req.id}].` }
  }
  if (req.kind === 'type') {
    const at = await runAction(tabId, { kind: 'prepare_type', id: req.id, clear: req.clear, expect: req.expect })
    if (!at.ok) return at
    await realInsertText(tabId, req.text ?? '')
    if (req.submit) await realKey(tabId, 'Enter')
    return { ok: true, message: `Typed "${req.text}" into [${req.id}]${req.submit ? ' and pressed Enter' : ''}.` }
  }
  if (req.kind === 'key' && req.key) {
    const at = await runAction(tabId, { kind: 'inspect', expect: req.expect })
    if (!at.ok) return at
    await realKey(tabId, req.key)
    return { ok: true, message: `Pressed ${req.key}.` }
  }
  return runAction(tabId, req)
}

export const readPage = defineTool({
  name: 'read_page',
  description:
    'Read the current page: returns its title, URL, numbered interactive elements and visible text. Call this before clicking or typing. Set full_text to true for much more text and the address of every link (long articles, lists of links).',
  schema: z.object({ full_text: z.boolean().optional().describe('Return up to ~12k characters of page text') }),
  label: (a) => (a.full_text ? 'Read the whole page' : 'Read page'),
  run: async ({ full_text }, ctx) => {
    const blocked = await blockedTabMessage(ctx, needTab(ctx))
    if (blocked) return blocked
    const snap = await takeSnapshot(needTab(ctx), { fullText: !!full_text, light: ctx.settings.lightMode, skipFrame: (url) => ruleFor(ctx, url) === 'blocked' })
    ctx.elements = elementMap(snap)
    return formatSnapshot(snap)
  },
})

export const click = defineTool({
  name: 'click',
  description: 'Click an element by its number from the latest page snapshot.',
  schema: z.object({ element_id: z.number().int() }),
  label: (a, ctx) => `Click ${named(ctx, a.element_id)}`,
  prepare: (a, ctx) => inspect(ctx, a.element_id),
  confirm: (_a, ctx) => (ctx.live ? clickRisk(ctx.live) : null),
  run: async ({ element_id }, ctx) => act(ctx, { kind: 'click', id: element_id, expect: ctx.live?.sig ?? '' }),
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
  prepare: (a, ctx) => inspect(ctx, a.element_id),
  confirm: (a, ctx) => (a.submit && ctx.live && !ctx.live.secret ? enterRisk(ctx.live) : null),
  run: async ({ element_id, text, submit, clear }, ctx) => act(ctx, { kind: 'type', id: element_id, text, submit, clear, expect: ctx.live?.sig ?? '' }),
})

export const selectOption = defineTool({
  name: 'select_option',
  description: 'Choose an option in a dropdown (<select>) by its number, matching the option text or value.',
  schema: z.object({ element_id: z.number().int(), value: z.string() }),
  label: (a, ctx) => `Select "${truncate(a.value, 30)}" in ${named(ctx, a.element_id)}`,
  prepare: (a, ctx) => inspect(ctx, a.element_id),
  run: async ({ element_id, value }, ctx) => act(ctx, { kind: 'select', id: element_id, value, expect: ctx.live?.sig ?? '' }),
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
  label: (a, ctx) => `Press ${keyName(a.key)}${ctx.live?.texts[0] ? ` in "${truncate(ctx.live.texts[0], 40)}"` : ''}`,
  prepare: (_a, ctx) => inspect(ctx),
  confirm: (a, ctx) => {
    if (!ctx.live) return null
    if (keyName(a.key) === 'Enter') return enterRisk(ctx.live)
    return /^( |space|spacebar)$/i.test(a.key) && ctx.live.kind !== 'field' ? clickRisk(ctx.live) : null
  },
  run: async ({ key }, ctx) => {
    if (ctx.live?.secret && key.length === 1) return 'Failed: BLOCKED: this is a password, payment, ID or one-time-code field. Spidy never types these.'
    return act(ctx, { kind: 'key', key: keyName(key), expect: ctx.live?.sig ?? '' })
  },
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
