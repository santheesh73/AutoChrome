export interface Settings {
  apiKey: string
  model: string
  baseUrl: string
  maxSteps: number
  confirmRisky: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  apiKey: '',
  model: 'llama-3.3-70b-versatile',
  baseUrl: 'https://api.groq.com/openai/v1',
  maxSteps: 25,
  confirmRisky: true,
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
  | { type: 'send'; text: string; windowId: number }
  | { type: 'stop' }
  | { type: 'confirm'; id: string; allow: boolean }
  | { type: 'reset'; windowId: number }

/** Messages from the background agent to the side panel. */
export type BgToPanel =
  | { type: 'turn_start' }
  | { type: 'delta'; text: string }
  | { type: 'step'; step: Step }
  | { type: 'confirm_request'; id: string; title: string; detail: string }
  | { type: 'status'; text: string }
  | { type: 'error'; message: string; action?: 'open_settings' }
  | { type: 'turn_end' }

export const PORT_NAME = 'spidy'
