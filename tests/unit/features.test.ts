import { describe, expect, it } from 'vitest'
import { nextDailyRun } from '../../src/background/routines'
import { plainText, reduceTurns, replyText, type Turn } from '../../src/shared/transcript'

describe('nextDailyRun', () => {
  it('schedules later today when the time is still ahead', () => {
    const now = new Date(2026, 11, 20, 8, 0)
    expect(new Date(nextDailyRun('09:30', now))).toEqual(new Date(2026, 11, 20, 9, 30))
  })
  it('schedules tomorrow when the time has passed', () => {
    const now = new Date(2026, 11, 20, 10, 0)
    expect(new Date(nextDailyRun('09:30', now))).toEqual(new Date(2026, 11, 21, 9, 30))
  })
})

describe('transcript', () => {
  it('builds a turn from agent events', () => {
    let t: Turn[] = [{ id: 'u', role: 'user', text: 'hi', parts: [] }]
    t = reduceTurns(t, { type: 'turn_start', routine: 'Morning' })
    t = reduceTurns(t, { type: 'status', text: 'Rate limited…' })
    t = reduceTurns(t, { type: 'step', step: { id: 's1', tool: 'read_page', label: 'Read page', status: 'running' } })
    t = reduceTurns(t, { type: 'step', step: { id: 's1', tool: 'read_page', label: 'Read page', status: 'ok' } })
    t = reduceTurns(t, { type: 'delta', text: 'Hello ' })
    t = reduceTurns(t, { type: 'delta', text: '**world**' })
    t = reduceTurns(t, { type: 'turn_end' })
    const a = t[1]
    expect(a.routine).toBe('Morning')
    expect(a.parts.map((p) => p.kind)).toEqual(['step', 'text'])
    expect(replyText(a)).toBe('Hello **world**')
  })

  it('turns Markdown into speakable text', () => {
    expect(plainText('## Top\n- **Laptop Alpha** — [link](https://x.y)\n- `code`')).toBe('Top\nLaptop Alpha — link\ncode')
  })
})
