import { z } from 'zod'
import { visionModelFor } from '../../shared/providers'
import type { Settings } from '../../shared/types'
import type { ToolDef } from '../groq'
import * as data from './chrome-data'
import { defineTool } from './types'
import * as memory from './memory'
import * as page from './page'
import * as tabs from './tabs'
import type { Tool } from './types'
import { lookAtScreen } from './vision'

const BASE_TOOLS: Tool<any>[] = [
  defineTool({
    name: 'update_plan',
    description: 'Set remaining milestones for complex requests. Remove verified milestones as you go.',
    schema: z.object({ remaining: z.array(z.string().trim().min(1).max(120)).max(8) }),
    label: () => 'Update plan',
    run: async ({ remaining }, ctx) => {
      ctx.updatePlan?.(remaining)
      return 'Plan updated.'
    },
  }),
  defineTool({
    name: 'verify_page',
    description: 'Check the latest page for expected visible text. Use after actions, before declaring success.',
    schema: z.object({ expected: z.string().trim().min(2).max(180) }),
    label: ({ expected }) => 'Verify “' + expected + '”',
    run: async ({ expected }, ctx) => {
      const snapshot = await page.readPage.run({ full_text: true }, ctx)
      if (/^(BLOCKED|Failed|Refused):/i.test(snapshot)) return snapshot
      const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, ' ')
      return normalize(snapshot).includes(normalize(expected))
        ? 'Verified the expected text in the current page snapshot.'
        : 'Failed: expected text was absent from the page snapshot. Do not repeat a submission.'
    },
  }),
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
