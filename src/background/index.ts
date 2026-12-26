import { PORT_NAME, type PanelToBg } from '../shared/types'
import { answerConfirm, resetChat, runAgent, stopRun } from './agent'
import { initRoutines } from './routines'

// Settings and the API key are only for Spidy's own pages, never for content scripts or web pages.
chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {})

// Clicking the toolbar icon (or the keyboard shortcut) opens Spidy in the side panel.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {})

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') await chrome.runtime.openOptionsPage()
})

// "Talk to Spidy" shortcut: open the panel and ask it to start listening.
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'voice-input') return
  const windowId = tab?.windowId ?? (await chrome.windows.getLastFocused()).id
  if (windowId == null) return
  await chrome.storage.session.set({ voiceRequest: { windowId, at: Date.now() } })
  await chrome.sidePanel.open({ windowId }).catch(() => {})
})

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return
  // Only Spidy's own pages may drive the agent.
  if (port.sender?.id !== chrome.runtime.id || !port.sender?.url?.startsWith(chrome.runtime.getURL(''))) {
    port.disconnect()
    return
  }
  const windows = new Set<number>()
  const emit = (msg: Parameters<Parameters<typeof runAgent>[0]['emit']>[0]) => {
    try {
      port.postMessage(msg)
    } catch {
      /* panel closed */
    }
  }
  port.onMessage.addListener((msg: PanelToBg) => {
    switch (msg.type) {
      case 'send':
        windows.add(msg.windowId)
        void runAgent({ text: msg.text, resume: msg.resume, recoveryId: msg.recoveryId, windowId: msg.windowId, emit, viaVoice: msg.viaVoice, routine: msg.routine })
        break
      case 'pause':
        stopRun(msg.windowId, emit, true)
        break
      case 'stop':
        stopRun(msg.windowId)
        break
      case 'confirm':
        answerConfirm(msg.id, msg.allow)
        break
      case 'reset':
        void resetChat(msg.windowId).finally(() => emit({ type: 'reset_done' }))
        break
    }
  })
  // Closing the panel stops whatever it started.
  port.onDisconnect.addListener(() => windows.forEach(id => stopRun(id, emit, true)))
})

initRoutines()
