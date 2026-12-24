import { describe, expect, it } from 'vitest'
import { normalizeUrl, SNAPSHOT_CLOSE, SNAPSHOT_OPEN } from '../../src/background/browser'
import { parseSSE, type ChatMessage } from '../../src/background/groq'
import { cutToolResults, collapseOldSnapshots, repairHistory, trimHistory } from '../../src/background/history'
import { clickRisk, enterRisk, riskyLabel } from '../../src/background/tools/safety'
import type { LiveElement } from '../../src/background/page-scripts'
import { tooLargeShare } from '../../src/background/groq'

describe('normalizeUrl', () => {
  it('keeps full URLs', () => expect(normalizeUrl('https://a.com/x')).toBe('https://a.com/x'))
  it('adds https to bare domains', () => expect(normalizeUrl('youtube.com')).toBe('https://youtube.com'))
  it('handles paths and localhost', () => {
    expect(normalizeUrl('github.com/anthropics')).toBe('https://github.com/anthropics')
    for (const u of ['localhost:3000/a', 'localhost', '127.0.0.1:8080', '192.168.1.1', '10.0.0.5/x', '172.16.0.1', 'printer.local', 'app.localhost:5173', '[::1]:3000'])
      expect(normalizeUrl(u)).toBe(`http://${u}`)
    for (const u of ['172.40.0.1', '8.8.8.8', '10.example.com', 'localhost.evil.com'])
      expect(normalizeUrl(u)).toBe(`https://${u}`)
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
  it('flags other wordings and languages', () => {
    for (const t of ['Confirm', 'Place your order', 'Proceed', 'Transfer funds', 'Erase account', 'Empty trash', 'Accept offer', 'Apply now', 'Confirm booking', '1-Click order', 'खरीदें', 'भुगतान करें', 'அனுப்பு', 'Comprar ahora', 'Jetzt kaufen', 'Löschen', '购买', '送信'])
      expect(riskyLabel(t), t).not.toBeNull()
  })
  it('does not nag about everyday buttons', () => {
    for (const t of ['Accept all', 'Accept cookies', 'Accept all cookies', 'Apply filters', 'Add to cart', 'View details', 'Next', 'Sign in', 'Order history', 'Order confirmation', 'Continue reading', 'Show more', 'Play', 'Download PDF', 'Read reviews'])
      expect(riskyLabel(t), t).toBeNull()
  })
  it('ignores harmless ones', () => {
    expect(riskyLabel('Search')).toBeNull()
    expect(riskyLabel('Next page')).toBeNull()
    expect(riskyLabel('Sender info')).toBeNull()
    expect(riskyLabel(undefined)).toBeNull()
  })
})

describe('risk of the live element', () => {
  const live = (p: Partial<LiveElement>): LiveElement => ({ kind: 'button', role: '', texts: [], search: false, postsForm: false, submitTexts: [], secret: false, url: '', sig: '', ...p })
  it('checks every name an element carries', () => expect(clickRisk(live({ texts: ['View details', 'Buy now'] }))).toContain('Buy'))
  it('asks about unnamed buttons and forms that send data', () => {
    expect(clickRisk(live({}))).toContain('no readable name')
    expect(clickRisk(live({ texts: ['Go'], postsForm: true }))).toContain('submits a form')
    expect(clickRisk(live({ texts: ['Go'], postsForm: true, search: true }))).toBeNull()
    expect(clickRisk(live({ kind: 'link', texts: ['About us'] }))).toBeNull()
  })
  it('lets Enter through only for searching', () => {
    expect(enterRisk(live({ kind: 'field', texts: ['Message'] }))).toContain('send or submit')
    expect(enterRisk(live({ kind: 'field', search: true, submitTexts: ['Search'] }))).toBeNull()
    expect(enterRisk(live({ kind: 'field', search: true, submitTexts: ['Send'] }))).toContain('Send')
    expect(enterRisk(live({ kind: 'frame' }))).toContain('frame')
    expect(enterRisk(live({ kind: 'none' }))).toBeNull()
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

describe('requests that are too big', () => {
  it('tells "too big" apart from "too fast"', () => {
    expect(tooLargeShare(429, 'rate_limit_exceeded', 'tokens per minute (TPM): Limit 8000, Used 2753, Requested 5468.')).toBeNull()
    expect(tooLargeShare(413, 'rate_limit_exceeded', 'Request too large (TPM): Limit 8000, Requested 16000')).toBeCloseTo(0.3)
    expect(tooLargeShare(400, 'context_length_exceeded', '')).toBe(0.4)
    expect(tooLargeShare(400, undefined, 'bad request')).toBeNull()
  })
  it('cuts long tool results but keeps the snapshot closed and the rest whole', () => {
    const msgs: ChatMessage[] = [{ role: 'user', content: 'u'.repeat(5000) }, tool('a', `${SNAPSHOT_OPEN}${'x'.repeat(9000)}${SNAPSHOT_CLOSE}`), tool('b', 'short')]
    const out = cutToolResults(msgs, 0.3)
    expect(out[0]).toBe(msgs[0])
    expect(out[2]).toBe(msgs[2])
    expect(out[1].content!.length).toBeLessThan(3000)
    expect(out[1].content!.endsWith(SNAPSHOT_CLOSE)).toBe(true)
  })
})
