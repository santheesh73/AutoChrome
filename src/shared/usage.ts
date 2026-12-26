import type { Settings } from './types'

export interface Usage {
  at: number
  model: string
  provider: string
  input: number
  output: number
  estimated: boolean
  ms: number
  cost?: number
  failed: boolean
}

export function chooseModel(s: Settings, complex: boolean) {
  return complex && s.reasoningModel?.trim() ? s.reasoningModel.trim() : s.model
}

export function costFor(s: Settings, input: number, output: number) {
  const rate = s.rates?.[s.provider + '/' + s.model]
  if (!rate || rate.input == null || rate.output == null) return undefined
  return (input * rate.input + output * rate.output) / 1_000_000
}

let writes = Promise.resolve()
export function recordUsage(row: Usage) {
  writes = writes.catch(() => {}).then(async () => {
    const { usage = [] } = await chrome.storage.local.get('usage') as { usage?: Usage[] }
    await chrome.storage.local.set({ usage: [...usage, row].slice(-500) })
  })
  return writes
}
