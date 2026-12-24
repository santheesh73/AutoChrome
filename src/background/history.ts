import type { ChatMessage } from './groq'
import { SNAPSHOT_CLOSE, SNAPSHOT_OPEN } from './browser'

const SNAPSHOT_RE = new RegExp(`${SNAPSHOT_OPEN}[\\s\\S]*?${SNAPSHOT_CLOSE}`, 'g')
const OLD_SNAPSHOT = '[older page snapshot removed to save space]'

/** Keeps only the newest page snapshot in the conversation; older ones are replaced by a marker. */
export function collapseOldSnapshots(messages: ChatMessage[]): void {
  let seenLatest = false
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.role !== 'tool' || !m.content.includes(SNAPSHOT_OPEN)) continue
    if (!seenLatest) {
      seenLatest = true
      continue
    }
    m.content = m.content.replace(SNAPSHOT_RE, OLD_SNAPSHOT)
  }
}

/** Light mode: shortens big tool results from earlier steps (the newest few stay whole). */
export function shrinkOldToolResults(messages: ChatMessage[], keepRecent = 4, maxChars = 300): void {
  for (let i = 0; i < messages.length - keepRecent; i++) {
    const m = messages[i]
    if (m.role === 'tool' && m.content.length > maxChars + 100) m.content = `${m.content.slice(0, maxChars)}…(older result shortened)`
  }
}

/** Cuts every long tool result to the given share of its length, for models or plans that take less text at once. */
export function cutToolResults(messages: ChatMessage[], share: number): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== 'tool' || m.content.length < 1000) return m
    const kept = m.content.slice(0, Math.max(600, Math.floor(m.content.length * share)))
    return { ...m, content: `${kept}\n…(cut to fit the model's limit)${m.content.includes(SNAPSHOT_CLOSE) ? `\n${SNAPSHOT_CLOSE}` : ''}` }
  })
}

/** Keeps the most recent turns within a character budget, cutting only at user-message boundaries. */
export function trimHistory(messages: ChatMessage[], maxChars = 24_000): ChatMessage[] {
  let total = 0
  let cut = messages.length
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    total += (m.content?.length ?? 0) + ('tool_calls' in m && m.tool_calls ? JSON.stringify(m.tool_calls).length : 0)
    if (m.role === 'user') {
      if (total > maxChars && cut < messages.length) break
      cut = i
    }
  }
  return messages.slice(cut)
}

/** Makes sure every assistant tool call has a tool result (needed after a stop or crash mid-step). */
export function repairHistory(messages: ChatMessage[]): void {
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]
    if (m.role !== 'assistant' || !m.tool_calls?.length) continue
    const answered = new Set<string>()
    let j = i + 1
    while (j < messages.length && messages[j].role === 'tool') {
      answered.add((messages[j] as { tool_call_id: string }).tool_call_id)
      j++
    }
    const missing = m.tool_calls.filter((c) => !answered.has(c.id))
    messages.splice(j, 0, ...missing.map((c): ChatMessage => ({ role: 'tool', tool_call_id: c.id, name: c.function.name, content: 'Cancelled: the user stopped Spidy.' })))
  }
}
