import { z } from 'zod'
import { getMemories, setMemories } from '../../shared/settings'
import { truncate, uid } from '../../shared/util'
import { defineTool } from './types'

export const MAX_MEMORIES = 100

export const remember = defineTool({
  name: 'remember',
  description:
    'Save a lasting fact or preference the user wants you to remember across conversations (e.g. "My name is Asha", "I prefer Amazon.in"). Only when the user asks you to remember something or clearly states a lasting preference. Never store passwords, card numbers or other secrets.',
  schema: z.object({ fact: z.string().min(2).max(300) }),
  label: (a) => `Remember: ${truncate(a.fact, 50)}`,
  // A web page could try to plant "facts" that steer later chats, so ask unless the user clearly said to remember.
  mandatory: true,
  confirm: (a, ctx) =>
    /\b(remember|note that|keep in mind|don'?t forget|save (this|that))\b/i.test(ctx.userText)
      ? null
      : `Spidy wants to save this to its memory: "${truncate(a.fact, 120)}". You did not ask it to remember anything.`,
  run: async ({ fact }) => {
    if (/\b(password|passcode|cvv|cvc|pin|otp)\b|\b\d{12,19}\b/i.test(fact)) return 'Refused: that looks like a secret. Spidy does not store passwords, PINs or card numbers.'
    const memories = (await getMemories()).filter(m => !m.expiresAt || m.expiresAt > Date.now())
    if (memories.some((m) => m.text.toLowerCase() === fact.toLowerCase())) return 'Already remembered.'
    await setMemories([...memories, { id: uid(), text: fact, createdAt: Date.now() }].slice(-MAX_MEMORIES))
    return `Remembered: "${fact}"`
  },
})

export const forget = defineTool({
  name: 'forget',
  description: 'Delete remembered facts that match the given text (use when the user asks you to forget something).',
  schema: z.object({ about: z.string().min(2) }),
  label: (a) => `Forget: ${truncate(a.about, 50)}`,
  mandatory: true,
  confirm: (a, ctx) =>
    /\b(forget|delete|remove|erase|clear|don'?t remember|stop remembering)\b/i.test(ctx.userText)
      ? null
      : `Spidy wants to delete what it remembers about "${truncate(a.about, 80)}". You did not ask it to forget anything.`,
  run: async ({ about }) => {
    const memories = await getMemories()
    const words = about.toLowerCase().split(/\s+/).filter((w) => w.length > 2)
    const keep = memories.filter((m) => !words.length || !words.every((w) => m.text.toLowerCase().includes(w)))
    const removed = memories.length - keep.length
    await setMemories(keep)
    return removed ? `Forgot ${removed} fact(s).` : 'Nothing matching was remembered.'
  },
})
