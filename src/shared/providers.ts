import type { Settings } from './types'

export type Provider = 'groq' | 'gemini' | 'ollama' | 'custom'

export interface ProviderInfo {
  label: string
  baseUrl: string
  defaultModel: string
  needsKey: boolean
  keyUrl?: string
  keyPlaceholder: string
  blurb: string
}

export const GROQ_URL = 'https://api.groq.com/openai/v1'

export const PROVIDERS: Record<Provider, ProviderInfo> = {
  groq: {
    label: 'Groq',
    baseUrl: GROQ_URL,
    defaultModel: 'openai/gpt-oss-120b',
    needsKey: true,
    keyUrl: 'https://console.groq.com/keys',
    keyPlaceholder: 'gsk_…',
    blurb: 'Very fast. The free tier has tight limits.',
  },
  gemini: {
    label: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    needsKey: true,
    keyUrl: 'https://aistudio.google.com/apikey',
    keyPlaceholder: 'AIza…',
    blurb: 'Strong at tools and images, with a bigger free allowance.',
  },
  ollama: {
    label: 'Ollama',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen3',
    needsKey: false,
    keyPlaceholder: '',
    blurb: 'Runs on your computer: private, no limits, needs a capable machine.',
  },
  custom: {
    label: 'Custom',
    baseUrl: '',
    defaultModel: '',
    needsKey: true,
    keyPlaceholder: 'API key',
    blurb: 'Any OpenAI-compatible API (OpenAI, OpenRouter, a local server…).',
  },
}

/** Works out the provider for settings saved before providers existed. */
export function inferProvider(baseUrl: string | undefined): Provider {
  const u = baseUrl ?? ''
  if (!u || u.includes('api.groq.com')) return 'groq'
  if (u.includes('generativelanguage.googleapis.com')) return 'gemini'
  if (/^https?:\/\/(localhost|127\.0\.0\.1):11434/.test(u)) return 'ollama'
  return 'custom'
}

export const isLocalProvider = (p: Provider) => !PROVIDERS[p].needsKey

/** Whether the main model has what it needs to be called. */
export function hasChatAccess(s: Pick<Settings, 'provider' | 'apiKey'>): boolean {
  return !PROVIDERS[s.provider].needsKey || !!s.apiKey
}

/** Where speech-to-text goes: the main provider if it is Groq/custom, otherwise Groq with its own key. */
export function speechConfig(s: Pick<Settings, 'provider' | 'apiKey' | 'baseUrl' | 'voiceKey'>): { baseUrl: string; key: string } | null {
  const cfg = s.provider === 'groq' || s.provider === 'custom' ? { baseUrl: s.baseUrl, key: s.apiKey } : { baseUrl: GROQ_URL, key: s.voiceKey }
  return cfg.key ? cfg : null
}

/** The model used to look at screenshots ('' = vision tool off). Gemini models can all see, so it defaults to the main model. */
export function visionModelFor(s: Pick<Settings, 'provider' | 'visionModel' | 'model'>): string {
  return s.visionModel || (s.provider === 'gemini' ? s.model : '')
}

const NOT_CHAT = /whisper|tts|guard|orpheus|playai|distil|embed|imagen|veo|nano-banana|aqa|native-audio|-live|image(?!n)|robotics|computer-use|lyria|safeguard/i
export const isChatModel = (id: string) => !NOT_CHAT.test(id)
export const isSpeechModel = (id: string) => /whisper/i.test(id)
