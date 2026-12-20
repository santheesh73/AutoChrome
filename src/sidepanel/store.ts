import { create } from 'zustand'
import type { BgToPanel, Step } from '../shared/types'
import { uid } from '../shared/util'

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
}

interface State {
  turns: Turn[]
  busy: boolean
  windowId: number | null
  addUser: (text: string) => void
  apply: (msg: BgToPanel) => void
  answerConfirm: (id: string, allow: boolean) => void
  clear: () => void
  hydrate: (turns: Turn[]) => void
}

function withLastAssistant(turns: Turn[], fn: (t: Turn) => Turn): Turn[] {
  const last = turns[turns.length - 1]
  if (!last || last.role !== 'assistant') return [...turns, fn({ id: uid(), role: 'assistant', parts: [] })]
  return [...turns.slice(0, -1), fn(last)]
}

export const useStore = create<State>((set) => ({
  turns: [],
  busy: false,
  windowId: null,

  addUser: (text) => set((s) => ({ turns: [...s.turns, { id: uid(), role: 'user', text, parts: [] }] })),

  apply: (msg) =>
    set((s) => {
      switch (msg.type) {
        case 'turn_start':
          return { busy: true, turns: [...s.turns, { id: uid(), role: 'assistant', parts: [] }] }
        case 'turn_end':
          return {
            busy: false,
            turns: withLastAssistant(s.turns, (t) => ({
              ...t,
              parts: t.parts.filter((p, i) => p.kind !== 'status' || (i === t.parts.length - 1 && p.text === 'Stopped.')),
            })),
          }
        case 'delta':
          return {
            turns: withLastAssistant(s.turns, (t) => {
              const parts = t.parts.filter((p) => p.kind !== 'status')
              const last = parts[parts.length - 1]
              if (last?.kind === 'text') return { ...t, parts: [...parts.slice(0, -1), { kind: 'text', text: last.text + msg.text }] }
              return { ...t, parts: [...parts, { kind: 'text', text: msg.text }] }
            }),
          }
        case 'step':
          return {
            turns: withLastAssistant(s.turns, (t) => {
              const parts = t.parts.filter((p) => p.kind !== 'status')
              const i = parts.findIndex((p) => p.kind === 'step' && p.step.id === msg.step.id)
              if (i >= 0) return { ...t, parts: parts.map((p, j) => (j === i ? { kind: 'step', step: msg.step } : p)) }
              return { ...t, parts: [...parts, { kind: 'step', step: msg.step }] }
            }),
          }
        case 'confirm_request':
          return {
            turns: withLastAssistant(s.turns, (t) => ({
              ...t,
              parts: [...t.parts, { kind: 'confirm', id: msg.id, title: msg.title, detail: msg.detail }],
            })),
          }
        case 'status':
          return {
            turns: withLastAssistant(s.turns, (t) => ({
              ...t,
              parts: [...t.parts.filter((p) => p.kind !== 'status'), { kind: 'status', text: msg.text }],
            })),
          }
        case 'error':
          return { turns: withLastAssistant(s.turns, (t) => ({ ...t, error: { message: msg.message, action: msg.action } })) }
      }
    }),

  answerConfirm: (id, allow) =>
    set((s) => ({
      turns: s.turns.map((t) => ({
        ...t,
        parts: t.parts.map((p) => (p.kind === 'confirm' && p.id === id ? { ...p, answer: allow ? 'allowed' : 'denied' } : p)),
      })),
    })),

  clear: () => set({ turns: [], busy: false }),

  hydrate: (turns) =>
    set({
      // A reopened panel can't resume a run that was cut off, so mark leftovers as finished.
      turns: turns.map((t) => ({
        ...t,
        parts: t.parts
          .filter((p) => p.kind !== 'status')
          .map((p) =>
            p.kind === 'step' && p.step.status === 'running'
              ? { ...p, step: { ...p.step, status: 'error' as const, detail: 'Interrupted' } }
              : p.kind === 'confirm' && !p.answer
                ? { ...p, answer: 'denied' as const }
                : p,
          ),
      })),
    }),
}))
