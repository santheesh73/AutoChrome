import { create } from 'zustand'
import { reduceTurns, type Part, type Turn } from '../shared/transcript'
import type { BgToPanel } from '../shared/types'
import { uid } from '../shared/util'

export type { Part, Turn }

interface State {
  turns: Turn[]
  busy: boolean
  completed?: boolean
  windowId: number | null
  addUser: (text: string, viaVoice?: boolean) => void
  apply: (msg: BgToPanel) => void
  answerConfirm: (id: string, allow: boolean) => void
  clear: () => void
  hydrate: (turns: Turn[]) => void
}

export const useStore = create<State>((set) => ({
  turns: [],
  busy: false,
  windowId: null,

  addUser: (text, viaVoice) => set((s) => ({ turns: [...s.turns, { id: uid(), role: 'user', text, parts: [], viaVoice }] })),

  apply: (msg) =>
    set((s) => ({
      turns: reduceTurns(s.turns, msg),
      ...(msg.type === 'turn_start' ? { busy: true } : msg.type === 'turn_end' ? { busy: false, completed: !!msg.completed } : {}),
    })),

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
