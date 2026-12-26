import { z } from 'zod'
import type { Settings } from '../../shared/types'
import type { LiveElement, PageElement } from '../page-scripts'

export interface ToolContext {
  updatePlan?: (remaining: string[]) => void
  windowId: number
  /** The tab Spidy is currently working in (null when no web page is open). */
  tabId: number | null
  signal: AbortSignal
  settings: Settings
  /** What the user actually asked for in this turn (used to tell their intent from page text). */
  userText: string
  /** Elements from the latest snapshot, by id — used for step labels and safety checks. */
  elements: Map<number, PageElement>
  /** The element about to be acted on, read from the page just before the action. */
  live?: LiveElement
  /** The frame that element is in (0 = the page itself). */
  liveFrame?: number
  /** The frame Spidy last typed or clicked in. */
  lastFrame?: number
  /** Set for scheduled runs, which work in their own tabs and leave the user's alone. */
  background?: {
    /** Tabs this run opened, and may therefore act on. */
    own: Set<number>
    /** The ones to close when the run ends. */
    scratch: Set<number>
  }
}

/** True when a scheduled run is looking at a tab the user opened: it may read it, not change it. */
export const isUsersTab = (ctx: ToolContext, tabId = ctx.tabId) => !!ctx.background && tabId != null && !ctx.background.own.has(tabId)

export interface Tool<S extends z.ZodObject = z.ZodObject> {
  name: string
  description: string
  schema: S
  /** Looks at the target on the live page before the label and approval are worked out. */
  prepare?: (args: z.infer<S>, ctx: ToolContext) => Promise<void>
  /** Short human-readable label for the step log, e.g. 'Click "Search"'. */
  label: (args: z.infer<S>, ctx: ToolContext) => string
  /** Ask even when "Ask before risky actions" is off (for actions a web page could trick Spidy into). */
  mandatory?: boolean
  /** Returns a reason when the action needs the user's approval first. */
  confirm?: (args: z.infer<S>, ctx: ToolContext) => string | null
  run: (args: z.infer<S>, ctx: ToolContext) => Promise<string>
}

export function defineTool<S extends z.ZodObject>(tool: Tool<S>): Tool<S> {
  return tool
}

export function needTab(ctx: ToolContext): number {
  if (ctx.tabId == null) throw new Error('No web page is open. Use navigate or open_tab first.')
  return ctx.tabId
}
