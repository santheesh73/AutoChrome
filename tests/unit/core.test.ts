import { describe, expect, it } from 'vitest'
import { normalizeUrl, SNAPSHOT_CLOSE, SNAPSHOT_OPEN } from '../../src/background/browser'
import { parseSSE, type ChatMessage } from '../../src/background/groq'
import { collapseOldSnapshots, repairHistory, trimHistory } from '../../src/background/history'
import { riskyLabel } from '../../src/background/tools/safety'

describe('normalizeUrl', () => {
  it('keeps full URLs', () => expect(normalizeUrl('https://a.com/x')).toBe('https://a.com/x'))
  it('adds https to bare domains', () => expect(normalizeUrl('youtube.com')).toBe('https://youtube.com'))
  it('handles paths and localhost', () => {
    expect(normalizeUrl('github.com/anthropics')).toBe('https://github.com/anthropics')
    expect(normalizeUrl('localhost:3000/a')).toBe('https://localhost:3000/a')
  })
  it('turns other text into a search', () =>
    expect(normalizeUrl('best pizza near me')).toBe('https://www.google.com/search?q=best%20pizza%20near%20me'))
})

describe('riskyLabel', () => {
  it('flags irreversible actions', () => {
    expect(riskyLabel('Buy now')).toBe('Buy')
    expect(riskyLabel('Place order')).toBe('Place order')
    expect(riskyLabel('Send')).toBe('Send')
    expect(riskyLabel('Delete conversation')).toBe('Delete')
  })
  it('ignores harmless ones', () => {
    expect(riskyLabel('Search')).toBeNull()
    expect(riskyLabel('Next page')).toBeNull()
    expect(riskyLabel('Sender info')).toBeNull()
    expect(riskyLabel(undefined)).toBeNull()
  })
})

const snap = (n: number) => `${SNAPSHOT_OPEN}\nsnapshot ${n}\n${SNAPSHOT_CLOSE}`
const tool = (id: string, content: string): ChatMessage => ({ role: 'tool', tool_call_id: id, name: 'read_page', content })
const call = (id: string): ChatMessage => ({ role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'read_page', arguments: '{}' } }] })

describe('history', () => {
  it('keeps only the newest snapshot', () => {
    const msgs: ChatMessage[] = [{ role: 'user', content: 'hi' }, call('a'), tool('a', 'Clicked.\n' + snap(1)), call('b'), tool('b', snap(2))]
    collapseOldSnapshots(msgs)
    expect((msgs[2] as { content: string }).content).toContain('older page snapshot removed')
    expect((msgs[2] as { content: string }).content).toContain('Clicked.')
    expect((msgs[4] as { content: string }).content).toContain('snapshot 2')
  })

  it('trims whole turns from the start', () => {
    const big = 'x'.repeat(10_000)
    const msgs: ChatMessage[] = [
      { role: 'user', content: big },
      { role: 'assistant', content: big },
      { role: 'user', content: big },
      { role: 'assistant', content: 'ok' },
      { role: 'user', content: 'latest' },
    ]
    const out = trimHistory(msgs, 15_000)
    expect(out[0]).toEqual({ role: 'user', content: big })
    expect(out).toHaveLength(3)
  })

  it('always keeps the current turn even if it is huge', () => {
    const out = trimHistory([{ role: 'user', content: 'x'.repeat(50_000) }], 100)
    expect(out).toHaveLength(1)
  })

  it('adds missing tool results after a stop', () => {
    const msgs: ChatMessage[] = [{ role: 'user', content: 'go' }, call('a')]
    repairHistory(msgs)
    expect(msgs[2]).toMatchObject({ role: 'tool', tool_call_id: 'a' })
  })
})

describe('parseSSE', () => {
  it('parses chunks split across reads', async () => {
    const enc = new TextEncoder()
    const parts = ['data: {"a":1}\n\nda', 'ta: {"a":2}\n\n', 'data: [DONE]\n\n']
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (const p of parts) c.enqueue(enc.encode(p))
        c.close()
      },
    })
    const out = []
    for await (const chunk of parseSSE(stream)) out.push(chunk)
    expect(out).toEqual([{ a: 1 }, { a: 2 }])
  })
})
