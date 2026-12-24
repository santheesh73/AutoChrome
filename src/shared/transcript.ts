import type { BgToPanel, Step } from './types'
import { uid } from './util'

export type Part =
  | { kind: 'text'; text: string }
  | { kind: 'step'; step: Step }
  | { kind: 'confirm'; id: string; title: string; detail: string; answer?: 'allowed' | 'denied' }
  | { kind: 'status'; text: string }

export interface Turn {
  id: string
  role: 'user' | 'assistant'
  text?: string
  parts: Part[]
  error?: { message: string; action?: 'open_settings' }
  /** Set when the turn came from a routine (shown as a label). */
  routine?: string
  viaVoice?: boolean
}

export const uiKey = (windowId: number) => `ui:${windowId}`

function withLastAssistant(turns: Turn[], fn: (t: Turn) => Turn): Turn[] {
  const last = turns[turns.length - 1]
  if (!last || last.role !== 'assistant') return [...turns, fn({ id: uid(), role: 'assistant', parts: [] })]
  return [...turns.slice(0, -1), fn(last)]
}

/** Applies one agent event to a transcript. Shared by the side panel and background routine runs. */
export function reduceTurns(turns: Turn[], msg: BgToPanel): Turn[] {
  switch (msg.type) {
    case 'turn_start':
      return [...turns, { id: uid(), role: 'assistant', parts: [], routine: msg.routine, viaVoice: msg.viaVoice }]
    case 'reset_done':
      return turns
    case 'turn_end':
      return withLastAssistant(turns, (t) => ({
        ...t,
        parts: t.parts.filter((p, i) => p.kind !== 'status' || (i === t.parts.length - 1 && p.text === 'Stopped.')),
      }))
    case 'delta':
      return withLastAssistant(turns, (t) => {
        const parts = t.parts.filter((p) => p.kind !== 'status')
        const last = parts[parts.length - 1]
        if (last?.kind === 'text') return { ...t, parts: [...parts.slice(0, -1), { kind: 'text', text: last.text + msg.text }] }
        return { ...t, parts: [...parts, { kind: 'text', text: msg.text }] }
      })
    case 'step':
      return withLastAssistant(turns, (t) => {
        const parts = t.parts.filter((p) => p.kind !== 'status')
        const i = parts.findIndex((p) => p.kind === 'step' && p.step.id === msg.step.id)
        if (i >= 0) return { ...t, parts: parts.map((p, j) => (j === i ? { kind: 'step', step: msg.step } : p)) }
        return { ...t, parts: [...parts, { kind: 'step', step: msg.step }] }
      })
    case 'confirm_request':
      return withLastAssistant(turns, (t) => ({ ...t, parts: [...t.parts, { kind: 'confirm', id: msg.id, title: msg.title, detail: msg.detail }] }))
    case 'status':
      return withLastAssistant(turns, (t) => ({ ...t, parts: [...t.parts.filter((p) => p.kind !== 'status'), { kind: 'status', text: msg.text }] }))
    case 'error':
      return withLastAssistant(turns, (t) => ({ ...t, error: { message: msg.message, action: msg.action } }))
  }
}

/** Plain text of an assistant turn's reply (for speech and notifications). */
export function replyText(turn: Turn | undefined): string {
  if (!turn) return ''
  return turn.parts
    .filter((p): p is Extract<Part, { kind: 'text' }> => p.kind === 'text')
    .map((p) => p.text)
    .join('\n')
}

/** Strips Markdown so text reads naturally aloud or in a notification. */
export function plainText(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/(\*\*|__|\*|_|~~)/g, '')
    .replace(/\|/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim()
}
