import { PORT_NAME, type PanelToBg } from '../shared/types'
import { SpidyAgent } from './agent'

// Clicking the toolbar icon (or the keyboard shortcut) opens Spidy in the side panel.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {})

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') await chrome.runtime.openOptionsPage()
})

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return
  const agent = new SpidyAgent((msg) => {
    try {
      port.postMessage(msg)
    } catch {
      /* panel closed */
    }
  })
  port.onMessage.addListener((msg: PanelToBg) => agent.handle(msg))
  port.onDisconnect.addListener(() => agent.stop())
})
