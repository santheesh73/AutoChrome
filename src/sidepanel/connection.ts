import { PORT_NAME, type BgToPanel, type PanelToBg } from '../shared/types'
import { useStore } from './store'

let port: chrome.runtime.Port | null = null
/** True from "New chat" until the background confirms: messages still on their way belong to the old chat. */
let resetting = false

function connect(): chrome.runtime.Port {
  const p = chrome.runtime.connect({ name: PORT_NAME })
  p.onMessage.addListener((msg: BgToPanel) => {
    if (msg.type === 'reset_done') resetting = false
    else if (!resetting) useStore.getState().apply(msg)
  })
  p.onDisconnect.addListener(() => {
    port = null
    resetting = false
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
  if (msg.type === 'reset') resetting = true
  try {
    port.postMessage(msg)
  } catch {
    port = connect()
    port.postMessage(msg)
  }
}
