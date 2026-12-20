import { z } from 'zod'
import type { Settings } from '../../shared/types'
import type { PageElement } from '../page-scripts'

export interface ToolContext {
  windowId: number
  /** The tab Spidy is currently working in (null when no web page is open). */
  tabId: number | null
  signal: AbortSignal
  settings: Settings
  /** What the user actually asked for in this turn (used to tell their intent from page text). */
  userText: string
  /** Elements from the latest snapshot, by id — used for step labels and safety checks. */
  elements: Map<number, PageElement>
}

export interface Tool<S extends z.ZodObject = z.ZodObject> {
  name: string
  description: string
  schema: S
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
