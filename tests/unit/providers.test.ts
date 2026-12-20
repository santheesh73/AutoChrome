import { afterEach, describe, expect, it, vi } from 'vitest'
import { authHeaders, chatStream, friendlyError, GEMINI_SKIP_SIGNATURE, GroqError, listModels, prepareMessages, readError, type ChatMessage } from '../../src/background/groq'
import { hasChatAccess, inferProvider, isChatModel, speechConfig, visionModelFor } from '../../src/shared/providers'
import { withDefaults } from '../../src/shared/settings'
import { DEFAULT_SETTINGS } from '../../src/shared/types'

const enc = new TextEncoder()
const sse = (...events: unknown[]) =>
  new Response(new ReadableStream({ start(c) { for (const e of events) c.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`)); c.enqueue(enc.encode('data: [DONE]\n\n')); c.close() } }), { status: 200 })
const gemini = { ...DEFAULT_SETTINGS, provider: 'gemini' as const, apiKey: 'k', model: 'gemini-2.5-flash', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai' }
const run = (settings = gemini) => chatStream({ settings, messages: [{ role: 'user', content: 'hi' }], tools: [], signal: new AbortController().signal, onDelta() {}, onStatus() {} })

afterEach(() => vi.unstubAllGlobals())

describe('providers', () => {
  it('works out the provider for settings saved before providers existed', () => {
    expect(inferProvider(undefined)).toBe('groq')
    expect(inferProvider('https://api.groq.com/openai/v1')).toBe('groq')
    expect(inferProvider('https://generativelanguage.googleapis.com/v1beta/openai')).toBe('gemini')
    expect(inferProvider('http://localhost:11434/v1')).toBe('ollama')
    expect(inferProvider('http://127.0.0.1:8080/v1')).toBe('custom')
    expect(withDefaults({ baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai' }).provider).toBe('gemini')
    expect(withDefaults({ provider: 'ollama' }).provider).toBe('ollama')
  })

  it('needs a key everywhere except Ollama', () => {
    expect(hasChatAccess({ provider: 'groq', apiKey: '' })).toBe(false)
    expect(hasChatAccess({ provider: 'gemini', apiKey: 'x' })).toBe(true)
    expect(hasChatAccess({ provider: 'ollama', apiKey: '' })).toBe(true)
    expect(authHeaders({ apiKey: '' }).Authorization).toBe('Bearer none')
  })

  it('sends speech to Groq with its own key unless the main provider can transcribe', () => {
    const base = { provider: 'gemini' as const, apiKey: 'gem', baseUrl: 'https://x', voiceKey: 'gsk' }
    expect(speechConfig(base)).toEqual({ baseUrl: 'https://api.groq.com/openai/v1', key: 'gsk' })
    expect(speechConfig({ ...base, voiceKey: '' })).toBeNull()
    expect(speechConfig({ ...base, provider: 'groq', baseUrl: 'https://api.groq.com/openai/v1' })?.key).toBe('gem')
    expect(speechConfig({ ...base, provider: 'custom' })?.baseUrl).toBe('https://x')
  })

  it('lets every Gemini model see screenshots', () => {
    expect(visionModelFor({ provider: 'gemini', visionModel: '', model: 'gemini-2.5-flash' })).toBe('gemini-2.5-flash')
    expect(visionModelFor({ provider: 'groq', visionModel: '', model: 'openai/gpt-oss-120b' })).toBe('')
    expect(visionModelFor({ provider: 'groq', visionModel: 'qwen/qwen3.8-27b', model: 'x' })).toBe('qwen/qwen3.8-27b')
  })

  it('keeps chat models and drops speech, image, audio and embedding ones', () => {
    for (const id of ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-3.1-pro-preview', 'openai/gpt-oss-120b', 'qwen3', 'llama3.1:8b']) expect(isChatModel(id), id).toBe(true)
    for (const id of ['gemini-2.5-flash-preview-tts', 'gemini-2.5-flash-image', 'gemini-nano-banana-3', 'text-embedding-004', 'imagen-4.0-generate', 'veo-3', 'whisper-large-v3', 'gemini-live-2.5-flash', 'meta-llama/llama-prompt-guard-2-22m'])
      expect(isChatModel(id), id).toBe(false)
  })
})

describe('light mode', () => {
  it('shortens old tool results but keeps the newest ones whole', async () => {
    const { shrinkOldToolResults } = await import('../../src/background/history')
    const big = 'x'.repeat(2000)
    const msgs: ChatMessage[] = [
      { role: 'user', content: 'go' },
      { role: 'tool', tool_call_id: 'a', name: 'read_page', content: big },
      { role: 'tool', tool_call_id: 'b', name: 'read_page', content: 'short' },
      { role: 'assistant', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'assistant', content: 'c' },
      { role: 'tool', tool_call_id: 'c', name: 'read_page', content: big },
    ]
    shrinkOldToolResults(msgs)
    expect(msgs[1].content?.length).toBeLessThan(400)
    expect(msgs[2].content).toBe('short')
    expect(msgs[6].content).toBe(big)
  })
  it('is off by default and survives migration of old settings', () => {
    expect(DEFAULT_SETTINGS.lightMode).toBe(false)
    expect(withDefaults({ model: 'x' }).lightMode).toBe(false)
  })
})

describe('Gemini compatibility', () => {
  const calls = (extra?: unknown): ChatMessage[] => [
    { role: 'user', content: 'go' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'read_page', arguments: '{}' }, ...(extra ? { extra_content: extra } : {}) }] },
    { role: 'tool', tool_call_id: 'a', name: 'read_page', content: 'ok' },
  ]
  const sigOf = (m: ChatMessage[]) => (m[1] as { tool_calls: { extra_content?: unknown }[] }).tool_calls[0].extra_content

  it('keeps Gemini thought signatures and fills in a stand-in for calls from other providers', () => {
    const real = { google: { thought_signature: 'REAL' } }
    expect(sigOf(prepareMessages('gemini', calls(real)))).toEqual(real)
    expect(sigOf(prepareMessages('gemini', calls()))).toEqual(GEMINI_SKIP_SIGNATURE)
  })
  it('strips the extra field for every other provider', () => {
    for (const p of ['groq', 'ollama', 'custom'] as const) expect(sigOf(prepareMessages(p, calls({ google: { thought_signature: 'X' } })))).toBeUndefined()
  })

  it('reads streamed tool calls that have no index, and keeps their signature', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sse(
      { choices: [{ delta: { tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_page', arguments: '{}' }, extra_content: { google: { thought_signature: 'S1' } } }] } }] },
      { choices: [{ delta: { tool_calls: [{ id: 'c2', type: 'function', function: { name: 'list_tabs', arguments: '{}' }, extra_content: { google: { thought_signature: 'S2' } } }] } }] },
    )))
    const out = await run()
    expect(out.toolCalls.map((c) => c.function.name)).toEqual(['read_page', 'list_tabs'])
    expect(out.toolCalls[0].extra_content).toEqual({ google: { thought_signature: 'S1' } })
  })

  it('still joins argument fragments streamed by index (Groq style)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sse(
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c', function: { name: 'web_search', arguments: '{"que' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'ry":"x"}' } }] } }] },
    )))
    expect((await run()).toolCalls[0].function.arguments).toBe('{"query":"x"}')
  })

  it('retries a 503 "high demand" error that arrives wrapped in a list', async () => {
    const busy = new Response(JSON.stringify([{ error: { code: 503, message: 'This model is currently experiencing high demand.', status: 'UNAVAILABLE' } }]), { status: 503 })
    const fetchMock = vi.fn().mockResolvedValueOnce(busy).mockResolvedValueOnce(sse({ choices: [{ delta: { content: 'hello' } }] }))
    vi.stubGlobal('fetch', fetchMock)
    expect((await run()).content).toBe('hello')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  }, 10_000)

  it('reads both error shapes', async () => {
    expect(await readError(new Response(JSON.stringify([{ error: { code: 400, message: 'bad', status: 'INVALID_ARGUMENT' } }])))).toEqual({ message: 'bad', code: '400' })
    expect(await readError(new Response(JSON.stringify({ error: { code: 'x', message: 'y' } })))).toEqual({ message: 'y', code: 'x' })
    expect(await readError(new Response('nope'))).toBeUndefined()
  })

  it('lists models without the "models/" prefix', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: 'models/gemini-2.5-flash' }, { id: 'models/gemini-2.5-pro' }] }))))
    expect(await listModels(gemini)).toEqual(['gemini-2.5-flash', 'gemini-2.5-pro'])
  })

  it('explains errors in terms of the provider in use', () => {
    expect(friendlyError(new GroqError(400, 'API key not valid. Please pass a valid API key.'), 'm', 'Gemini').message).toMatch(/Gemini rejected the API key/)
    expect(friendlyError(new GroqError(429, 'quota'), 'm', 'Gemini').message).toMatch(/Gemini rate limit or quota/)
    expect(friendlyError(new TypeError('fetch failed'), 'm', 'Ollama', true).message).toMatch(/OLLAMA_ORIGINS/)
    expect(friendlyError(new TypeError('fetch failed'), 'm', 'Gemini').message).toMatch(/internet/)
  })
})
