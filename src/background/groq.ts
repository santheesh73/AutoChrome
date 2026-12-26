import { validateBaseUrl } from '../shared/security'
import type { Settings } from '../shared/types'
import { sleep } from '../shared/util'
import { cutToolResults } from './history'

export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
  /** Provider-specific data that must be sent back unchanged (Gemini's thought_signature). */
  extra_content?: unknown
}

/** Gemini accepts this stand-in for tool calls it did not produce itself (e.g. from an earlier Groq chat). */
export const GEMINI_SKIP_SIGNATURE = { google: { thought_signature: 'skip_thought_signature_validator' } }

/**
 * Adapts the stored conversation to the provider about to receive it:
 * Gemini needs every tool call to carry a thought signature; other providers reject the extra field.
 */
export function prepareMessages(provider: Settings['provider'], messages: ChatMessage[]): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== 'assistant' || !m.tool_calls?.length) return m
    return {
      ...m,
      tool_calls: m.tool_calls.map((c) => {
        const { extra_content: _drop, ...rest } = c
        return provider === 'gemini' ? { ...rest, extra_content: c.extra_content ?? GEMINI_SKIP_SIGNATURE } : rest
      }),
    }
  })
}

export function authHeaders(s: Pick<Settings, 'apiKey'>): Record<string, string> {
  return { Authorization: `Bearer ${s.apiKey || 'none'}` }
}

/** Providers sometimes wrap the error in a list ([{ error }]) instead of { error }. */
export async function readError(res: Response): Promise<{ message?: string; code?: string } | undefined> {
  const raw = (await res.json().catch(() => null)) as unknown
  const body = (Array.isArray(raw) ? raw[0] : raw) as { error?: { message?: string; code?: string | number; status?: string } } | null
  const e = body?.error
  return e ? { message: e.message, code: e.code != null ? String(e.code) : e.status } : undefined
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

/** The validated API base URL (https, or http on this computer only). */
export function apiBase(settings: Pick<Settings, 'baseUrl'>): string {
  const bad = validateBaseUrl(settings.baseUrl)
  if (bad) throw new GroqError(400, bad, 'insecure_base_url')
  return settings.baseUrl.replace(/\/$/, '')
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
  onUsage?: (input: number, output: number) => void
  settings: Settings
  messages: ChatMessage[]
  tools: ToolDef[]
  signal: AbortSignal
  onDelta: (text: string) => void
  onStatus: (text: string) => void
}

const MAX_RETRIES = 3

/** Groq rejects a malformed tool call (e.g. a missing argument) with a 400 or even a 500. */
export function isBadToolCall(_status: number, code?: string, message?: string): boolean {
  return code === 'tool_use_failed' || /tool call validation failed|failed to call a function|did not match schema/i.test(message ?? '')
}

/**
 * How much of the text to keep when a request is too big to ever be accepted (waiting won't help), or null if it isn't.
 * Groq says: "Limit 8000, Requested 9210". The fixed parts (prompt, tools) can't shrink, so aim well below the ratio.
 */
export function tooLargeShare(status: number, code?: string, message = ''): number | null {
  const limit = Number(message.match(/\blimit:? (\d+)/i)?.[1])
  const requested = Number(message.match(/\brequested:? (\d+)/i)?.[1])
  if (limit && requested) return requested > limit ? Math.max(0.15, (limit / requested) * 0.6) : null
  return status === 413 || code === 'context_length_exceeded' || /request too large|maximum context length|context_length_exceeded/i.test(message) ? 0.4 : null
}

const TOOL_RETRY_HINT: ChatMessage = {
  role: 'system',
  content: 'Your last tool call was invalid (a required argument was missing or wrong). Call the tool again with ALL required arguments filled in, exactly as its schema says.',
}

/** One streaming chat-completion call to Groq, with retries for rate limits and malformed tool calls. */
export async function chatStream(opts: StreamOptions): Promise<{ content: string; toolCalls: ToolCall[] }> {
  const { settings, tools, signal } = opts
  let messages = opts.messages
  for (let attempt = 0; ; attempt++) {
    const retryBadCall = () => {
      opts.onStatus('The model fumbled a tool call — retrying…')
      messages = [...opts.messages, TOOL_RETRY_HINT]
    }
    const res = await fetch(`${apiBase(settings)}/chat/completions`, {
      method: 'POST',
      signal,
      headers: { ...authHeaders(settings), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: settings.model,
        messages: prepareMessages(settings.provider, messages),
        ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
        stream: true,
        temperature: attempt > 0 ? 0.1 : 0.3,
      }),
    })

    if ([400, 413, 429].includes(res.status) && attempt < MAX_RETRIES) {
      const err = await readError(res.clone())
      const share = tooLargeShare(res.status, err?.code, err?.message)
      const smaller = share && cutToolResults(messages, share)
      if (smaller && JSON.stringify(smaller).length < JSON.stringify(messages).length) {
        opts.onStatus('That page is too long for your plan — retrying with less of it…')
        messages = smaller
        continue
      }
    }
    if (res.status === 429 && attempt < MAX_RETRIES) {
      const wait = retryAfterSeconds(res.headers.get('retry-after')) ?? 2 ** attempt * 3
      opts.onStatus(`Groq rate limit reached — retrying in ${wait}s…`)
      await sleep(wait * 1000, signal)
      continue
    }
    if (!res.ok) {
      const err = await readError(res)
      if (isBadToolCall(res.status, err?.code, err?.message) && attempt < MAX_RETRIES) {
        retryBadCall()
        continue
      }
      if ([500, 502, 503, 504].includes(res.status) && attempt < MAX_RETRIES) {
        const wait = 2 ** attempt * 2
        opts.onStatus(`The model service is busy — retrying in ${wait}s…`)
        await sleep(wait * 1000, signal)
        continue
      }
      throw new GroqError(res.status, err?.message ?? (res.statusText || `HTTP ${res.status}`), err?.code)
    }
    if (!res.body) throw new GroqError(500, 'Empty response from Groq')

    let content = ''
    const calls: ToolCall[] = []
    let badCall = false
    for await (const chunk of parseSSE(res.body)) {
      if (chunk.error) {
        if (isBadToolCall(500, chunk.error.code, chunk.error.message) && attempt < MAX_RETRIES) {
          badCall = true
          break
        }
        throw new GroqError(500, chunk.error.message ?? 'Groq stream error', chunk.error.code)
      }
      const usage = chunk.usage ?? chunk.x_groq?.usage
      if (Number.isFinite(usage?.prompt_tokens) && Number.isFinite(usage?.completion_tokens)) {
        opts.onUsage?.(usage.prompt_tokens, usage.completion_tokens)
      }
      const delta = chunk.choices?.[0]?.delta
      if (!delta) continue
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content
        opts.onDelta(delta.content)
      }
      for (const tc of delta.tool_calls ?? []) {
        // Some providers (Gemini) send each complete call in its own chunk with no index.
        const i: number = tc.index ?? (tc.id ? calls.length : Math.max(calls.length - 1, 0))
        calls[i] ??= { id: '', type: 'function', function: { name: '', arguments: '' } }
        if (tc.id) calls[i].id = tc.id
        if (tc.extra_content) calls[i].extra_content = tc.extra_content
        if (tc.function?.name) calls[i].function.name += tc.function.name
        if (tc.function?.arguments) calls[i].function.arguments += tc.function.arguments
      }
    }
    if (badCall) {
      retryBadCall()
      continue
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
  const res = await fetch(`${apiBase(settings)}/models`, { headers: authHeaders(settings) })
  if (!res.ok) {
    const err = await readError(res)
    throw new GroqError(res.status, err?.message ?? `HTTP ${res.status}`)
  }
  const body = (await res.json()) as { data?: { id: string; active?: boolean }[]; models?: { name: string }[] }
  // Ollama's /v1/models and Gemini's list use the usual shape; Gemini prefixes ids with "models/".
  const ids = ((body.data ?? body.models?.map((m) => ({ id: m.name, active: true })) ?? []) as { id: string; active?: boolean }[]).filter((m) => m.active !== false).map((m) => m.id.replace(/^models\//, ''))
  return [...new Set(ids)].sort()
}

/** Turns API errors into a sentence a person can act on. `who` names the service ("Gemini", "Ollama"…). */
export function friendlyError(e: unknown, model: string, who = 'the model service', local = false): { message: string; action?: 'open_settings' } {
  if (e instanceof GroqError) {
    if (e.status === 401 || e.status === 403 || /api key not valid|invalid api key|api_key_invalid/i.test(e.message))
      return { message: `${who} rejected the API key. Check it in Settings.`, action: 'open_settings' }
    if (e.code === 'insecure_base_url') return { message: e.message, action: 'open_settings' }
    if (e.status === 404 || e.code === 'model_not_found' || e.code === 'model_decommissioned')
      return { message: `The model "${model}" isn't available on ${who}. Pick another one in Settings.`, action: 'open_settings' }
    if (tooLargeShare(e.status, e.code, e.message) != null) return { message: `That was too much text for "${model}" on your ${who} plan. Turn on Light mode in Settings, or start a new chat.`, action: 'open_settings' }
    if (e.status === 429) return { message: `${who} rate limit or quota reached. Wait a minute and try again, pick a lighter model, or check your plan.` }
    if (isBadToolCall(e.status, e.code, e.message))
      return { message: `"${model}" keeps producing invalid tool calls. Try again, or pick a stronger model in Settings.`, action: 'open_settings' }
    if (e.status === 503 || e.status === 502 || e.status === 504) return { message: `${who} is overloaded right now. Try again in a moment.` }
    return { message: `${who} error (${e.status}): ${e.message}` }
  }
  if (e instanceof TypeError)
    return {
      message: local
        ? `Couldn't reach ${who}. Is it running? Start it with OLLAMA_ORIGINS=chrome-extension://* so Chrome is allowed to connect.`
        : `Couldn't reach ${who}. Check your internet connection.`,
    }
  return { message: e instanceof Error ? e.message : String(e) }
}
