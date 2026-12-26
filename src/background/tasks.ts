import type { Memory } from '../shared/types'
import type { ToolCall } from './groq'

export const checkpointKey = (windowId: number) => 'task:' + windowId

export interface Checkpoint {
  recoveryId?: string
  text: string
  steps: number
  tabId: number | null
  url?: string
  plan: string[]
  provider: string
  unresolved?: boolean
  safe: boolean
  history: import('./groq').ChatMessage[]
}

const observations = new Set(['verify_page', 'read_page', 'list_tabs', 'search_history', 'search_bookmarks', 'look_at_screen', 'wait', 'update_plan'])
export function canResume(name: string) {
  return observations.has(name)
}

export class ProgressGuard {
  private last = ''
  private result = ''
  private repeats = 0

  observe(call: ToolCall, tab: number | null, result: string) {
    const key = JSON.stringify([tab, call.function.name, call.function.arguments])
    this.repeats = this.last === key && this.result === result ? this.repeats + 1 : 1
    this.last = key
    this.result = result
    return this.repeats >= 2
  }
}

export function relevantMemories(items: Memory[], query: string, limit: number) {
  const tokens = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
  const terms = tokens(query)
  return items.filter(m => !m.expiresAt || m.expiresAt > Date.now())
    .map(item => ({ item, score: [...tokens(item.text)].filter(word => terms.has(word)).length }))
    .sort((a, b) => b.score - a.score || b.item.createdAt - a.item.createdAt)
    .slice(0, limit).map(entry => entry.item)
}
