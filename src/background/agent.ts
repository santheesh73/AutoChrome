import { z } from 'zod'
import { appendAudit } from '../shared/audit'
import { hasChatAccess, isLocalProvider, PROVIDERS } from '../shared/providers'
import { hostOf } from '../shared/security'
import { getSettings } from '../shared/settings'
import type { BgToPanel, Step } from '../shared/types'
import { isAbort, uid } from '../shared/util'
import { getTargetTab, normalizeUrl } from './browser'
import { detachAll } from './debugger-input'
import { chatStream, friendlyError, type ChatMessage, type ToolCall } from './groq'
import { collapseOldSnapshots, repairHistory, shrinkOldToolResults, trimHistory } from './history'
import type { LiveElement, PageElement } from './page-scripts'
import { buildSystemPrompt } from './prompts'
import { isUsersTab, toToolDefs, toolsFor, type Tool, type ToolContext } from './tools'
import { blockedMessage, ruleFor } from './tools/tabs'

const historyKey = (windowId: number) => `history:${windowId}`

async function loadHistory(windowId: number): Promise<ChatMessage[]> {
  const stored = (await chrome.storage.session.get(historyKey(windowId))) as Record<string, ChatMessage[] | undefined>
  return stored[historyKey(windowId)] ?? []
}

async function saveHistory(windowId: number, messages: ChatMessage[]): Promise<void> {
  await chrome.storage.session.set({ [historyKey(windowId)]: messages.slice(-80) })
}

/** Starts a new chat: drops the current run, if any, and forgets the conversation. */
export async function resetChat(windowId: number): Promise<void> {
  const run = active.get(windowId)
  if (run) {
    run.discarded = true
    active.delete(windowId)
    run.abort.abort()
  }
  await chrome.storage.session.remove(historyKey(windowId))
}

export interface RunOptions {
  text: string
  windowId: number
  emit: (msg: BgToPanel) => void
  viaVoice?: boolean
  /** Name of the routine that started this run, if any. */
  routine?: string
  /** No one is watching (scheduled routine): risky actions are refused instead of asking. */
  unattended?: boolean
  /** Called instead of finishing normally when the user started a new chat meanwhile. */
  onDiscard?: () => void
}

interface ActiveRun {
  abort: AbortController
  /** The user started a new chat: drop this run without saving or showing anything more. */
  discarded?: boolean
  emit: (msg: BgToPanel) => void
}

/** One run at a time per browser window, whoever started it (panel or routine). */
const active = new Map<number, ActiveRun>()
const confirms = new Map<string, (allow: boolean) => void>()
/** Element numbers from each tab's latest snapshot, kept between turns for labels and safety checks. */
const elementCache = new Map<number, Map<number, PageElement>>()

export function isBusy(windowId: number): boolean {
  return active.has(windowId)
}

export function stopRun(windowId: number): void {
  active.get(windowId)?.abort.abort()
}

export function answerConfirm(id: string, allow: boolean): void {
  confirms.get(id)?.(allow)
}

/** Runs the agent loop for one user message. Resolves with Spidy's final reply text. */
export async function runAgent(opts: RunOptions): Promise<string> {
  const { windowId, emit: send } = opts
  let run: ActiveRun | undefined
  const emit = (msg: BgToPanel) => {
    if (!run?.discarded) send(msg)
  }
  opts = { ...opts, emit }
  if (active.has(windowId)) {
    emit({ type: 'error', message: 'Spidy is still working on the last request. Press Stop first.' })
    return ''
  }
  const settings = await getSettings()
  emit({ type: 'turn_start', viaVoice: opts.viaVoice, routine: opts.routine })
  if (!hasChatAccess(settings)) {
    emit({ type: 'error', message: `Add your ${PROVIDERS[settings.provider].label} API key in Settings to wake Spidy up.`, action: 'open_settings' })
    emit({ type: 'turn_end' })
    return ''
  }

  const abort = new AbortController()
  run = { abort, emit }
  active.set(windowId, run)
  const tools = toolsFor(settings)
  const toolMap = new Map(tools.map((t) => [t.name, t]))
  const toolDefs = toToolDefs(tools)

  const history = await loadHistory(windowId)
  history.push({ role: 'user', content: opts.routine ? `[Routine "${opts.routine}"] ${opts.text}` : opts.text })
  const tab = await getTargetTab(windowId)
  const ctx: ToolContext = {
    windowId,
    tabId: tab?.id ?? null,
    signal: abort.signal,
    settings,
    userText: opts.text,
    elements: (tab?.id != null && elementCache.get(tab.id)) || new Map(),
    background: opts.unattended ? { own: new Set(), scratch: new Set() } : undefined,
  }
  let reply = ''

  try {
    let finished = false
    let emptyReplies = 0
    for (let step = 0; step < settings.maxSteps; step++) {
      collapseOldSnapshots(history)
      shrinkOldToolResults(history, 4, settings.lightMode ? 300 : 600)
      const messages: ChatMessage[] = [
        { role: 'system', content: await buildSystemPrompt(ctx, !!opts.unattended) },
        ...trimHistory(history, settings.lightMode ? 8_000 : settings.provider === 'groq' ? 12_000 : undefined),
      ]
      const { content, toolCalls } = await chatStream({
        settings,
        messages,
        tools: toolDefs,
        signal: abort.signal,
        onDelta: (t) => emit({ type: 'delta', text: t }),
        onStatus: (t) => emit({ type: 'status', text: t }),
      })
      if (!content.trim() && !toolCalls.length) {
        if (emptyReplies++ === 0) {
          emit({ type: 'status', text: 'The model sent an empty reply — trying again…' })
          continue
        }
        const note = "The model didn't send an answer. Please ask again, or pick another model in Settings."
        emit({ type: 'delta', text: (reply ? '\n\n' : '') + note })
        reply += (reply ? '\n\n' : '') + note
        history.push({ role: 'assistant', content: note })
        finished = true
        break
      }
      if (content) reply += (reply ? '\n\n' : '') + content
      history.push(toolCalls.length ? { role: 'assistant', content: content || null, tool_calls: toolCalls } : { role: 'assistant', content })
      if (!toolCalls.length) {
        finished = true
        break
      }
      for (const call of toolCalls) {
        const result = await executeTool(call, ctx, toolMap, opts)
        history.push({ role: 'tool', tool_call_id: call.id, name: call.function.name, content: result })
        if (ctx.tabId != null) elementCache.set(ctx.tabId, ctx.elements)
      }
    }
    if (!finished) {
      const note = `I stopped after ${settings.maxSteps} steps so I don't run forever. Tell me to continue if you'd like me to keep going.`
      emit({ type: 'delta', text: (reply ? '\n\n' : '') + note })
      reply += (reply ? '\n\n' : '') + note
      history.push({ role: 'assistant', content: note })
    }
  } catch (e) {
    repairHistory(history)
    if (isAbort(e) || abort.signal.aborted) {
      emit({ type: 'status', text: 'Stopped.' })
      history.push({ role: 'assistant', content: '(Stopped by the user.)' })
    } else {
      console.error('[Spidy]', e)
      const err = friendlyError(e, settings.model, PROVIDERS[settings.provider].label, isLocalProvider(settings.provider))
      emit({ type: 'error', ...err })
      reply = reply || err.message
    }
  } finally {
    if (!run.discarded) await saveHistory(windowId, history).catch(() => {})
    await detachAll()
    if (ctx.background?.scratch.size) await chrome.tabs.remove([...ctx.background.scratch]).catch(() => {})
    if (run.discarded) opts.onDiscard?.()
    else active.delete(windowId)
    emit({ type: 'turn_end' })
  }
  return reply
}

const NAV_TOOLS = new Set(['navigate', 'open_tab'])
const ACTING_TOOLS = new Set(['click', 'type_text', 'select_option', 'press_key'])
/** Tools that change the current tab: a scheduled run may not use them on a tab the user opened. */
const TAB_CHANGING_TOOLS = new Set([...ACTING_TOOLS, 'scroll', 'go_back', 'reload'])

function safeUrl(raw: string): string | undefined {
  try {
    return normalizeUrl(raw)
  } catch {
    return undefined
  }
}

async function executeTool(call: ToolCall, ctx: ToolContext, toolMap: Map<string, Tool<any>>, opts: RunOptions): Promise<string> {
  const { emit } = opts
  const tool = toolMap.get(call.function.name)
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

  const tabUrl = async () => (ctx.tabId != null ? (await chrome.tabs.get(ctx.tabId).catch(() => null))?.url : undefined)
  const target = NAV_TOOLS.has(tool.name) ? safeUrl(String((args as { url?: string }).url ?? '')) : ACTING_TOOLS.has(tool.name) ? await tabUrl() : undefined
  const rule = ruleFor(ctx, target)
  const usersTab = TAB_CHANGING_TOOLS.has(tool.name) && isUsersTab(ctx)

  // Look at the live element first, so the label and approval below describe what is really there.
  ctx.live = undefined
  ctx.liveFrame = 0
  let prepareError: unknown
  if (tool.prepare && rule !== 'blocked' && !usersTab) await tool.prepare(args, ctx).catch((e) => (prepareError = e ?? new Error('Could not check the page.')))

  const step: Step = { id: call.id || uid(), tool: tool.name, label: tool.label(args, ctx), status: 'running' }
  const update = (patch: Partial<Step>) => {
    Object.assign(step, patch)
    emit({ type: 'step', step: { ...step } })
  }
  update({})
  const record = (status: Step['status'], note?: string) =>
    void tabUrl().then((url) => appendAudit({ t: Date.now(), tool: tool.name, label: step.label, host: hostOf(url), status, note }).catch(() => {}))

  // Site rules: never touch blocked sites; ask before acting on sensitive ones.
  let siteReason: string | null = null
  if (rule === 'blocked') {
    update({ status: 'denied', detail: 'Blocked site' })
    record('denied', 'blocked site')
    return blockedMessage(hostOf(target))
  }
  if (usersTab) {
    update({ status: 'denied', detail: 'Routines never change a tab you have open' })
    record('denied', "user's own tab (unattended)")
    return 'REFUSED: this tab belongs to the user, and a scheduled routine must not change it. To work on this page, load its address with navigate: it opens in a separate background tab.'
  }
  if (prepareError) {
    const message = prepareError instanceof Error ? prepareError.message : String(prepareError)
    update({ status: 'error', detail: message })
    record('error', message)
    return `Error: ${message}`
  }
  // An embedded frame can belong to another site (a bank's payment form, say): its own rule counts too.
  const live = ctx.live as LiveElement | undefined
  const frameUrl = ctx.liveFrame ? live?.url : undefined
  const frameRule = ruleFor(ctx, frameUrl)
  if (frameRule === 'blocked') {
    update({ status: 'denied', detail: 'Blocked site' })
    record('denied', 'blocked site (embedded)')
    return blockedMessage(hostOf(frameUrl))
  }
  if (frameRule === 'sensitive') siteReason = `This part of the page belongs to "${hostOf(frameUrl)}", a sensitive site. Spidy asks before every action there.`
  if (rule === 'sensitive' && ACTING_TOOLS.has(tool.name)) siteReason = `"${hostOf(target)}" is a sensitive site (banking, payments, accounts or one you chose). Spidy asks before every action there.`

  const reason = siteReason ?? tool.confirm?.(args, ctx)
  const mandatory = !!siteReason || !!tool.mandatory
  if (reason && (ctx.settings.confirmRisky || mandatory)) {
    if (opts.unattended) {
      update({ status: 'denied', detail: 'Needs approval — not allowed in unattended routines' })
      record('denied', 'needs approval (unattended)')
      return 'REFUSED: this action needs the user\'s approval, and nobody is watching this scheduled routine. Do not try it again; finish and tell the user what is left for them to do.'
    }
    const allowed = await askConfirm(step.label, reason, ctx.signal, emit)
    if (!allowed) {
      update({ status: 'denied' })
      record('denied', 'user denied')
      return 'The user DENIED this action. Do not retry it. Tell the user you stopped, and ask what they would like instead.'
    }
  }

  try {
    const out = await tool.run(args, ctx)
    const failed = out.startsWith('Failed:') || out.startsWith('Refused:') || out.startsWith('BLOCKED:')
    const injected = out.includes('SECURITY WARNING')
    update({
      status: failed ? 'error' : 'ok',
      detail: failed ? out.split('\n')[0].replace(/^(Failed|Refused):\s*/, '') : injected ? 'This page contains text aimed at AI agents — ignored' : undefined,
    })
    record(failed ? 'error' : 'ok', injected ? 'page tried to instruct the AI' : undefined)
    return out
  } catch (e) {
    if (isAbort(e)) throw e
    const message = e instanceof Error ? e.message : String(e)
    update({ status: 'error', detail: message })
    record('error', message)
    return `Error: ${message}`
  }
}

function askConfirm(title: string, detail: string, signal: AbortSignal, emit: (m: BgToPanel) => void): Promise<boolean> {
  const id = uid()
  return new Promise<boolean>((resolve, reject) => {
    const onAbort = () => {
      confirms.delete(id)
      const e = new Error('Stopped')
      e.name = 'AbortError'
      reject(e)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    confirms.set(id, (allow) => {
      signal.removeEventListener('abort', onAbort)
      confirms.delete(id)
      resolve(allow)
    })
    emit({ type: 'confirm_request', id, title, detail })
  })
}
