import type { BgToPanel, PanelToBg, Step } from '../shared/types'
import { getSettings } from '../shared/settings'
import { isAbort, uid } from '../shared/util'
import { getTargetTab, PageAccessError } from './browser'
import { chatStream, friendlyError, type ChatMessage, type ToolCall } from './groq'
import { collapseOldSnapshots, repairHistory, trimHistory } from './history'
import { buildSystemPrompt } from './prompts'
import { TOOL_DEFS, TOOL_MAP, type ToolContext } from './tools'
import { z } from 'zod'

const historyKey = (windowId: number) => `history:${windowId}`

async function loadHistory(windowId: number): Promise<ChatMessage[]> {
  const stored = (await chrome.storage.session.get(historyKey(windowId))) as Record<string, ChatMessage[] | undefined>
  return stored[historyKey(windowId)] ?? []
}

async function saveHistory(windowId: number, messages: ChatMessage[]): Promise<void> {
  await chrome.storage.session.set({ [historyKey(windowId)]: messages.slice(-80) })
}

/** One agent per side-panel connection. Conversation history is kept per browser window. */
export class SpidyAgent {
  private abort: AbortController | null = null
  private confirms = new Map<string, (allow: boolean) => void>()

  constructor(private emit: (msg: BgToPanel) => void) {}

  handle(msg: PanelToBg): void {
    switch (msg.type) {
      case 'send':
        void this.run(msg.text, msg.windowId)
        break
      case 'stop':
        this.stop()
        break
      case 'confirm':
        this.confirms.get(msg.id)?.(msg.allow)
        break
      case 'reset':
        this.stop()
        void chrome.storage.session.remove(historyKey(msg.windowId))
        break
    }
  }

  stop(): void {
    this.abort?.abort()
    for (const resolve of this.confirms.values()) resolve(false)
    this.confirms.clear()
  }

  private async run(text: string, windowId: number): Promise<void> {
    if (this.abort) {
      this.emit({ type: 'error', message: 'Spidy is still working on the last request. Press Stop first.' })
      return
    }
    const settings = await getSettings()
    if (!settings.apiKey) {
      this.emit({ type: 'turn_start' })
      this.emit({ type: 'error', message: 'Add your Groq API key in Settings to wake Spidy up.', action: 'open_settings' })
      this.emit({ type: 'turn_end' })
      return
    }

    const abort = new AbortController()
    this.abort = abort
    this.emit({ type: 'turn_start' })

    const history = await loadHistory(windowId)
    history.push({ role: 'user', content: text })
    const tab = await getTargetTab(windowId)
    const ctx: ToolContext = { windowId, tabId: tab?.id ?? null, signal: abort.signal, settings, elements: new Map() }

    try {
      let finished = false
      for (let step = 0; step < settings.maxSteps; step++) {
        collapseOldSnapshots(history)
        const messages: ChatMessage[] = [{ role: 'system', content: await buildSystemPrompt(ctx) }, ...trimHistory(history)]
        const { content, toolCalls } = await chatStream({
          settings,
          messages,
          tools: TOOL_DEFS,
          signal: abort.signal,
          onDelta: (t) => this.emit({ type: 'delta', text: t }),
          onStatus: (t) => this.emit({ type: 'status', text: t }),
        })
        history.push(toolCalls.length ? { role: 'assistant', content: content || null, tool_calls: toolCalls } : { role: 'assistant', content })
        if (!toolCalls.length) {
          finished = true
          break
        }
        for (const call of toolCalls) {
          const result = await this.executeTool(call, ctx)
          history.push({ role: 'tool', tool_call_id: call.id, name: call.function.name, content: result })
        }
      }
      if (!finished) {
        const note = `I stopped after ${settings.maxSteps} steps so I don't run forever. Tell me to continue if you'd like me to keep going.`
        this.emit({ type: 'delta', text: note })
        history.push({ role: 'assistant', content: note })
      }
    } catch (e) {
      repairHistory(history)
      if (isAbort(e) || abort.signal.aborted) {
        this.emit({ type: 'status', text: 'Stopped.' })
        history.push({ role: 'assistant', content: '(Stopped by the user.)' })
      } else {
        console.error('[Spidy]', e)
        const err = friendlyError(e, settings.model)
        this.emit({ type: 'error', ...err })
      }
    } finally {
      await saveHistory(windowId, history).catch(() => {})
      this.abort = null
      this.confirms.clear()
      this.emit({ type: 'turn_end' })
    }
  }

  private async executeTool(call: ToolCall, ctx: ToolContext): Promise<string> {
    const tool = TOOL_MAP.get(call.function.name)
    if (!tool) return `Error: unknown tool "${call.function.name}".`

    let raw: unknown
    try {
      raw = JSON.parse(call.function.arguments || '{}') ?? {}
    } catch {
      return 'Error: tool arguments were not valid JSON.'
    }
    const parsed = tool.schema.safeParse(raw)
    if (!parsed.success) return `Error: invalid arguments — ${z.prettifyError(parsed.error)}`
    const args = parsed.data

    const step: Step = { id: call.id || uid(), tool: tool.name, label: tool.label(args, ctx), status: 'running' }
    const update = (patch: Partial<Step>) => {
      Object.assign(step, patch)
      this.emit({ type: 'step', step: { ...step } })
    }
    update({})

    if (ctx.settings.confirmRisky) {
      const reason = tool.confirm?.(args, ctx)
      if (reason) {
        const allowed = await this.askConfirm(step.label, reason, ctx.signal)
        if (!allowed) {
          update({ status: 'denied' })
          return 'The user DENIED this action. Do not retry it. Tell the user you stopped, and ask what they would like instead.'
        }
      }
    }

    try {
      const out = await tool.run(args, ctx)
      update({ status: out.startsWith('Failed:') ? 'error' : 'ok', detail: out.startsWith('Failed:') ? out.slice(8).split('\n')[0] : undefined })
      return out
    } catch (e) {
      if (isAbort(e)) throw e
      const message = e instanceof Error ? e.message : String(e)
      update({ status: 'error', detail: message })
      if (e instanceof PageAccessError) return `Error: ${message}`
      return `Error: ${message}`
    }
  }

  private askConfirm(title: string, detail: string, signal: AbortSignal): Promise<boolean> {
    const id = uid()
    return new Promise<boolean>((resolve, reject) => {
      const onAbort = () => {
        this.confirms.delete(id)
        const e = new Error('Stopped')
        e.name = 'AbortError'
        reject(e)
      }
      signal.addEventListener('abort', onAbort, { once: true })
      this.confirms.set(id, (allow) => {
        signal.removeEventListener('abort', onAbort)
        this.confirms.delete(id)
        resolve(allow)
      })
      this.emit({ type: 'confirm_request', id, title, detail })
    })
  }
}
