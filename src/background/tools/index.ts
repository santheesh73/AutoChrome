import { z } from 'zod'
import type { ToolDef } from '../groq'
import * as page from './page'
import * as tabs from './tabs'
import type { Tool } from './types'

export const TOOLS: Tool<any>[] = [
  page.readPage,
  page.click,
  page.typeText,
  page.selectOption,
  page.scroll,
  page.pressKey,
  page.wait,
  tabs.navigate,
  tabs.webSearch,
  tabs.goBack,
  tabs.reload,
  tabs.listTabs,
  tabs.openTab,
  tabs.switchTab,
  tabs.closeTabs,
]

export const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]))

export const TOOL_DEFS: ToolDef[] = TOOLS.map((t) => {
  const { $schema: _ignored, ...parameters } = z.toJSONSchema(t.schema) as Record<string, unknown>
  return { type: 'function', function: { name: t.name, description: t.description, parameters } }
})

export type { Tool, ToolContext } from './types'
