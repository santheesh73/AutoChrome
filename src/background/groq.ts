import type { Settings } from '../shared/types'
import { sleep } from '../shared/util'

export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; name: string; content: string }

export interface ToolDef {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

export class GroqError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message)
    this.name = 'GroqError'
  }
}

/** Parses an OpenAI-style server-sent-events stream into JSON chunks. */
export async function* parseSSE(stream: ReadableStream<Uint8Array>): AsyncGenerator<any> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let nl: number
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim()
        buffer = buffer.slice(nl + 1)
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (data === '[DONE]') return
        try {
          yield JSON.parse(data)
        } catch {
          /* ignore malformed keep-alive lines */
        }
      }
    }
  } finally {
    reader.releaseLock()
  }
}

interface StreamOptions {
  settings: Settings
  messages: ChatMessage[]
  tools: ToolDef[]
  signal: AbortSignal
  onDelta: (text: string) => void
  onStatus: (text: string) => void
}

const MAX_RETRIES = 3

/** One streaming chat-completion call to Groq, with retries for rate limits and malformed tool calls. */
export async function chatStream(opts: StreamOptions): Promise<{ content: string; toolCalls: ToolCall[] }> {
  const { settings, messages, tools, signal } = opts
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${settings.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      signal,
      headers: { Authorization: `Bearer ${settings.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: settings.model,
        messages,
        ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
        stream: true,
        temperature: 0.3,
      }),
    })

    if (res.status === 429 && attempt < MAX_RETRIES) {
      const wait = retryAfterSeconds(res.headers.get('retry-after')) ?? 2 ** attempt * 3
      opts.onStatus(`Groq rate limit reached — retrying in ${wait}s…`)
      await sleep(wait * 1000, signal)
      continue
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string; code?: string } } | null
      const err = body?.error
      if (res.status === 400 && err?.code === 'tool_use_failed' && attempt < MAX_RETRIES) {
        opts.onStatus('The model fumbled a tool call — retrying…')
        continue
      }
      throw new GroqError(res.status, err?.message ?? (res.statusText || `HTTP ${res.status}`), err?.code)
    }
    if (!res.body) throw new GroqError(500, 'Empty response from Groq')

    let content = ''
    const calls: ToolCall[] = []
    for await (const chunk of parseSSE(res.body)) {
      if (chunk.error) throw new GroqError(500, chunk.error.message ?? 'Groq stream error', chunk.error.code)
      const delta = chunk.choices?.[0]?.delta
      if (!delta) continue
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content
        opts.onDelta(delta.content)
      }
      for (const tc of delta.tool_calls ?? []) {
        const i: number = tc.index ?? calls.length
        calls[i] ??= { id: '', type: 'function', function: { name: '', arguments: '' } }
        if (tc.id) calls[i].id = tc.id
        if (tc.function?.name) calls[i].function.name += tc.function.name
        if (tc.function?.arguments) calls[i].function.arguments += tc.function.arguments
      }
    }
    const toolCalls = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${Date.now()}_${i}` }))
    return { content, toolCalls }
  }
}

function retryAfterSeconds(header: string | null): number | null {
  if (!header) return null
  const n = Number(header)
  return Number.isFinite(n) ? Math.min(Math.max(Math.ceil(n), 1), 60) : null
}

/** Lists the models available to this API key. */
export async function listModels(settings: Pick<Settings, 'apiKey' | 'baseUrl'>): Promise<string[]> {
  const res = await fetch(`${settings.baseUrl.replace(/\/$/, '')}/models`, {
    headers: { Authorization: `Bearer ${settings.apiKey}` },
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
    throw new GroqError(res.status, body?.error?.message ?? `HTTP ${res.status}`)
  }
  const body = (await res.json()) as { data: { id: string; active?: boolean }[] }
  return body.data
    .filter((m) => m.active !== false)
    .map((m) => m.id)
    .sort()
}

export const isSpeechModel = (id: string) => /whisper/i.test(id)
export const isChatModel = (id: string) => !/whisper|tts|guard|orpheus|playai|distil/i.test(id)

/** Turns API errors into a sentence a person can act on. */
export function friendlyError(e: unknown, model: string): { message: string; action?: 'open_settings' } {
  if (e instanceof GroqError) {
    if (e.status === 401) return { message: 'Groq rejected the API key. Check it in Settings.', action: 'open_settings' }
    if (e.status === 404 || e.code === 'model_not_found' || e.code === 'model_decommissioned')
      return { message: `The model "${model}" isn't available on Groq. Pick another one in Settings.`, action: 'open_settings' }
    if (e.status === 429) return { message: 'Groq rate limit reached. Wait a minute and try again, or pick a lighter model in Settings.' }
    return { message: `Groq error (${e.status}): ${e.message}` }
  }
  if (e instanceof TypeError) return { message: "Couldn't reach Groq. Check your internet connection." }
  return { message: e instanceof Error ? e.message : String(e) }
}
