import { afterEach, describe, expect, it, vi } from 'vitest'
import { chatStream, friendlyError, GroqError, isBadToolCall } from '../../src/background/groq'
import { DEFAULT_SETTINGS } from '../../src/shared/types'

const enc = new TextEncoder()
const sse = (...events: unknown[]) =>
  new Response(new ReadableStream({ start(c) { for (const e of events) c.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`)); c.enqueue(enc.encode('data: [DONE]\n\n')); c.close() } }), { status: 200 })
const bad = (status: number) =>
  new Response(JSON.stringify({ error: { message: "tool call validation failed: parameters for tool web_search did not match schema: errors: [missing properties: 'query']" } }), { status, headers: { 'content-type': 'application/json' } })
const good = () => sse({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'web_search', arguments: '{"query":"India"}' } }] } }] })

const run = () => chatStream({ settings: { ...DEFAULT_SETTINGS, apiKey: 'k' }, messages: [{ role: 'user', content: 'Search India' }], tools: [], signal: new AbortController().signal, onDelta() {}, onStatus() {} })

afterEach(() => vi.unstubAllGlobals())

describe('bad tool calls', () => {
  it('are recognised whatever the status', () => {
    expect(isBadToolCall(500, undefined, "tool call validation failed: ... missing properties: 'query'")).toBe(true)
    expect(isBadToolCall(400, 'tool_use_failed')).toBe(true)
    expect(isBadToolCall(500, undefined, 'internal error')).toBe(false)
  })

  it('are retried after a 500 and the retry carries a correction hint', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(bad(500)).mockResolvedValueOnce(good())
    vi.stubGlobal('fetch', fetchMock)
    const out = await run()
    expect(out.toolCalls[0].function.arguments).toBe('{"query":"India"}')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const second = JSON.parse(fetchMock.mock.calls[1][1].body)
    expect(second.messages.at(-1).content).toMatch(/invalid/)
  })

  it('are retried when the error arrives mid-stream', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(sse({ error: { message: 'tool call validation failed: missing properties' } })).mockResolvedValueOnce(good())
    vi.stubGlobal('fetch', fetchMock)
    expect((await run()).toolCalls).toHaveLength(1)
  })

  it('give a helpful message if the model never gets it right', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => bad(500)))
    const err = await run().catch((e) => e)
    expect(err).toBeInstanceOf(GroqError)
    expect(friendlyError(err, 'qwen/qwen3.8-27b').message).toMatch(/invalid tool calls/)
  })
})
