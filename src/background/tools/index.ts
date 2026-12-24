import { z } from 'zod'
import { visionModelFor } from '../../shared/providers'
import type { Settings } from '../../shared/types'
import type { ToolDef } from '../groq'
import * as data from './chrome-data'
import * as memory from './memory'
import * as page from './page'
import * as tabs from './tabs'
import type { Tool } from './types'
import { lookAtScreen } from './vision'

const BASE_TOOLS: Tool<any>[] = [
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
  data.searchHistory,
  data.searchBookmarks,
  data.addBookmark,
  memory.remember,
  memory.forget,
]

/** The tools available with these settings (the vision tool needs a vision model). */
export function toolsFor(settings: Settings): Tool<any>[] {
  return visionModelFor(settings) ? [...BASE_TOOLS, lookAtScreen] : BASE_TOOLS
}

export const ALL_TOOLS: Tool<any>[] = [...BASE_TOOLS, lookAtScreen]

export function toToolDefs(tools: Tool<any>[]): ToolDef[] {
  return tools.map((t) => {
    // Drop schema boilerplate that costs tokens on every step and tells the model nothing.
    const { $schema: _ignored, ...parameters } = JSON.parse(
      JSON.stringify(z.toJSONSchema(t.schema), (k, v) => (k === 'additionalProperties' || Math.abs(v) === Number.MAX_SAFE_INTEGER ? undefined : v)),
    ) as Record<string, unknown>
    return { type: 'function', function: { name: t.name, description: t.description, parameters } }
  })
}

export { isUsersTab } from './types'
export type { Tool, ToolContext } from './types'
