/**
 * Real mouse and keyboard input through the Chrome DevTools Protocol (chrome.debugger).
 * Used only when "Real input" is on in Settings: some sites ignore synthetic events.
 * While attached, Chrome shows a "Spidy started debugging this browser" bar.
 */
const attached = new Set<number>()

export async function hasDebuggerPermission(): Promise<boolean> {
  return chrome.permissions.contains({ permissions: ['debugger'] })
}

async function attach(tabId: number): Promise<void> {
  if (attached.has(tabId)) return
  await chrome.debugger.attach({ tabId }, '1.3')
  attached.add(tabId)
}

async function send(tabId: number, method: string, params: Record<string, unknown>): Promise<void> {
  await attach(tabId)
  await chrome.debugger.sendCommand({ tabId }, method, params)
}

export async function realClick(tabId: number, x: number, y: number): Promise<void> {
  const base = { x, y, button: 'left', clickCount: 1 }
  await send(tabId, 'Input.dispatchMouseEvent', { ...base, type: 'mouseMoved', button: 'none' })
  await send(tabId, 'Input.dispatchMouseEvent', { ...base, type: 'mousePressed' })
  await send(tabId, 'Input.dispatchMouseEvent', { ...base, type: 'mouseReleased' })
}

export async function realInsertText(tabId: number, text: string): Promise<void> {
  if (text) await send(tabId, 'Input.insertText', { text })
}

const KEYS: Record<string, { code: string; keyCode: number; text?: string }> = {
  Enter: { code: 'Enter', keyCode: 13, text: '\r' },
  Tab: { code: 'Tab', keyCode: 9 },
  Escape: { code: 'Escape', keyCode: 27 },
  Backspace: { code: 'Backspace', keyCode: 8 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  PageDown: { code: 'PageDown', keyCode: 34 },
  PageUp: { code: 'PageUp', keyCode: 33 },
  Space: { code: 'Space', keyCode: 32, text: ' ' },
}

export async function realKey(tabId: number, key: string): Promise<void> {
  const k = KEYS[key] ?? { code: key, keyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0, text: key.length === 1 ? key : undefined }
  const common = { key: key === 'Space' ? ' ' : key, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode }
  await send(tabId, 'Input.dispatchKeyEvent', { ...common, type: k.text ? 'keyDown' : 'rawKeyDown', text: k.text })
  await send(tabId, 'Input.dispatchKeyEvent', { ...common, type: 'keyUp' })
}

/** Detaches from every tab (called when a run ends so the debugging bar goes away). */
export async function detachAll(): Promise<void> {
  for (const tabId of attached) await chrome.debugger.detach({ tabId }).catch(() => {})
  attached.clear()
}

globalThis.chrome?.debugger?.onDetach?.addListener((source) => {
  if (source.tabId != null) attached.delete(source.tabId)
})
