import { PORT_NAME, type BgToPanel, type PanelToBg } from '../shared/types'
import { useStore } from './store'

let port: chrome.runtime.Port | null = null

function connect(): chrome.runtime.Port {
  const p = chrome.runtime.connect({ name: PORT_NAME })
  p.onMessage.addListener((msg: BgToPanel) => useStore.getState().apply(msg))
  p.onDisconnect.addListener(() => {
    port = null
    const s = useStore.getState()
    if (s.busy) {
      s.apply({ type: 'error', message: 'Lost the connection to Spidy. Please try again.' })
      s.apply({ type: 'turn_end' })
    }
  })
  return p
}

export function send(msg: PanelToBg): void {
  port ??= connect()
  try {
    port.postMessage(msg)
  } catch {
    port = connect()
    port.postMessage(msg)
  }
}
