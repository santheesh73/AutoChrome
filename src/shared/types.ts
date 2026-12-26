import type { Provider } from './providers'

export type VoiceReplies = 'voice' | 'always' | 'off'

export interface Settings {
  reasoningModel?: string
  rates?: Record<string, { input?: number; output?: number }>
  localVoice?: boolean
  localVoiceUrl?: string
  localVoiceModel?: string
  persistTasks?: boolean
  /** Which service the main model comes from. */
  provider: Provider
  /** Key for the main provider (not needed for Ollama). */
  apiKey: string
  /** Groq key used only for speech-to-text when the main provider isn't Groq. */
  voiceKey: string
  /** Each provider's own key and model, remembered when you switch. */
  saved: Partial<Record<Provider, { apiKey: string; model: string; baseUrl?: string }>>
  model: string
  baseUrl: string
  maxSteps: number
  confirmRisky: boolean
  /** Groq speech-to-text model for the mic button. */
  sttModel: string
  /** When Spidy reads its replies aloud. */
  voiceReplies: VoiceReplies
  /** Optional image-capable model for the look_at_screen tool ('' turns the tool off). */
  visionModel: string
  /** Use Chrome's debugger API for real mouse/keyboard input (shows a debugging banner). */
  realInput: boolean
  /** Listen for "Hey Spidy" while the side panel is open. */
  wakeWord: boolean
  /** Sends far less text to the model per step (smaller page snapshots, shorter history) to stay under token limits. */
  lightMode: boolean
  theme: 'system' | 'dark' | 'light'
  /** Sites Spidy must never read or act on (one host per entry). */
  blockedSites: string[]
  /** Sites where Spidy asks before every action (on top of the built-in banking/payment list). */
  askSites: string[]
  /** Ask before acting on banking, payment, password-manager, account and government sites. */
  askOnSensitive: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  provider: 'groq',
  apiKey: '',
  voiceKey: '',
  saved: {},
  model: 'openai/gpt-oss-120b',
  baseUrl: 'https://api.groq.com/openai/v1',
  maxSteps: 25,
  confirmRisky: true,
  sttModel: 'whisper-large-v3-turbo',
  voiceReplies: 'voice',
  visionModel: '',
  realInput: false,
  wakeWord: false,
  lightMode: false,
  theme: 'system',
  blockedSites: [],
  askSites: [],
  askOnSensitive: true,
}

export interface Memory {
  expiresAt?: number
  id: string
  text: string
  createdAt: number
}

export type RoutineSchedule =
  | { kind: 'manual' }
  | { kind: 'daily'; time: string; weekdaysOnly?: boolean }
  | { kind: 'interval'; minutes: number }

export interface Routine {
  id: string
  name: string
  prompt: string
  schedule: RoutineSchedule
  enabled: boolean
  lastRun?: number
}

export type StepStatus = 'running' | 'ok' | 'error' | 'denied'

export interface Step {
  id: string
  tool: string
  label: string
  status: StepStatus
  detail?: string
}

/** Messages from the side panel to the background agent. */
export type PanelToBg =
  | { type: 'send'; resume?: boolean; recoveryId?: string; text: string; windowId: number; viaVoice?: boolean; routine?: string }
  | { type: 'pause'; windowId: number }
  | { type: 'stop'; windowId: number }
  | { type: 'confirm'; id: string; allow: boolean }
  | { type: 'reset'; windowId: number }

/** Messages from the background agent to the side panel. */
export type BgToPanel =
  | { type: 'turn_start'; viaVoice?: boolean; routine?: string }
  | { type: 'delta'; text: string }
  | { type: 'step'; step: Step }
  | { type: 'confirm_request'; id: string; title: string; detail: string }
  | { type: 'status'; text: string }
  | { type: 'error'; message: string; action?: 'open_settings' }
  | { type: 'turn_end'; completed?: boolean }
  /** The old conversation is gone; nothing sent before this belongs to the new one. */
  | { type: 'reset_done' }

export const PORT_NAME = 'spidy'

/** Broadcast by the background while a routine runs, so an open panel can follow along. */
export interface TranscriptBroadcast {
  type: 'transcript'
  windowId: number
  turns: import('./transcript').Turn[]
  busy: boolean
}
