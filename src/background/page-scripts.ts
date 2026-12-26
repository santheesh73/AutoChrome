/**
 * Functions injected into web pages with chrome.scripting.executeScript.
 * Chrome serializes each function on its own, so they must be fully self-contained:
 * no imports, no outside helpers, no closures over module variables.
 */

export interface PageElement {
  id: number
  role: string
  label: string
  extra: string
  inView: boolean
  /** The embedded frame it lives in (absent for the page itself). */
  frameId?: number
}

export interface PageSnapshot {
  url: string
  title: string
  elements: PageElement[]
  hiddenCount: number
  text: string
  scroll: string
  /** Visible embedded frames (payment forms, editors, widgets…). */
  frames?: PageSnapshot[]
}

/** What a frame looks like from inside. Also clears element numbers left over from earlier snapshots. */
export function probeFrame(): { url: string; width: number; height: number } {
  const clear = (root: Document | ShadowRoot) => {
    for (const el of Array.from(root.querySelectorAll('*'))) {
      el.removeAttribute('data-spidy-id')
      if (el.shadowRoot) clear(el.shadowRoot)
    }
  }
  clear(document)
  return { url: location.href, width: innerWidth, height: innerHeight }
}

/** Regex sources describing fields that hold secrets (see SECRET_FIELD). */
export interface SecretPatterns {
  autocomplete: string
  hint: string
}

/** What an element says and does at this moment, read straight from the page just before acting on it. */
export interface LiveElement {
  kind: 'field' | 'button' | 'link' | 'frame' | 'other' | 'none'
  role: string
  /** Every name the element carries: visible text, aria-label, tooltip, image alt… */
  texts: string[]
  /** Belongs to searching rather than sending. */
  search: boolean
  /** Clicking it submits a form that sends data (method="post"). */
  postsForm: boolean
  /** Names of the submit buttons of the form it is in. */
  submitTexts: string[]
  secret: boolean
  /** Address of the page or frame it is in. */
  url: string
  /** Fingerprint: the action is refused if this changed since it was checked. */
  sig: string
}

export interface ActionRequest {
  kind: 'click' | 'type' | 'select' | 'scroll' | 'key' | 'locate' | 'prepare_type' | 'inspect'
  /** Fingerprint from 'inspect'. */
  expect?: string
  id?: number
  text?: string
  submit?: boolean
  clear?: boolean
  value?: string
  direction?: 'up' | 'down' | 'top' | 'bottom'
  key?: string
}

export interface ActionResult {
  ok: boolean
  message: string
  /** For 'inspect'. */
  live?: LiveElement
  /** For 'locate' / 'prepare_type': the element's centre in viewport coordinates. */
  x?: number
  y?: number
}

export function snapshotPage(maxElements: number, maxText: number, secret: SecretPatterns, firstId = 1, allLinks = true): PageSnapshot {
  const isSecretField = (f: HTMLInputElement | HTMLTextAreaElement): boolean => {
    const hint = [f.name, f.id, f.getAttribute('aria-label'), f.placeholder, ...Array.from(f.labels ?? []).map((l) => l.textContent)].join(' ')
    return f.type === 'password' || new RegExp(secret.autocomplete, 'i').test(f.getAttribute('autocomplete') ?? '') || new RegExp(secret.hint, 'i').test(hint)
  }

  const SELECTOR = [
    'a[href]', 'button', 'input:not([type=hidden])', 'textarea', 'select', 'summary',
    '[role=button]', '[role=link]', '[role=checkbox]', '[role=radio]', '[role=tab]', '[role=menuitem]',
    '[role=option]', '[role=combobox]', '[role=textbox]', '[role=searchbox]', '[role=switch]',
    '[contenteditable=""]', '[contenteditable=true]', '[onclick]',
  ].join(',')

  const clean = (s: string | null | undefined, n: number) => {
    const t = (s ?? '').replace(/\s+/g, ' ').trim()
    return t.length > n ? t.slice(0, n - 1) + '…' : t
  }

  // Collect matches from the document and from any open shadow roots (web components).
  const deepQueryAll = (root: Document | ShadowRoot, sel: string): Element[] => {
    const out: Element[] = Array.from(root.querySelectorAll(sel))
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const sr = (n as Element).shadowRoot
      if (sr) out.push(...deepQueryAll(sr, sel))
    }
    return out
  }

  for (const el of deepQueryAll(document, '[data-spidy-id]')) el.removeAttribute('data-spidy-id')

  const vw = window.innerWidth
  const vh = window.innerHeight
  const candidates: { el: HTMLElement; inView: boolean }[] = []
  const nodes = deepQueryAll(document, SELECTOR)
  // Keep document order across shadow roots so related items stay together.
  nodes.sort((a, b) => (a === b ? 0 : a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
  for (const node of nodes) {
    const el = node as HTMLElement
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') continue
    // Skip elements nested inside another clickable that is already listed (e.g. <span> inside <a>)
    const parentHit = candidates.length && candidates[candidates.length - 1].el.contains(el)
    if (parentHit && !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) continue
    const inView = r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw
    candidates.push({ el, inView })
  }

  const visibleFirst = [...candidates.filter((c) => c.inView), ...candidates.filter((c) => !c.inView)]
  const chosen = new Set(visibleFirst.slice(0, maxElements).map((c) => c.el))
  const ordered = candidates.filter((c) => chosen.has(c.el))

  const roleOf = (el: HTMLElement): string => {
    const explicit = el.getAttribute('role')
    if (explicit) return explicit
    if (el.isContentEditable) return 'textbox'
    switch (el.tagName) {
      case 'A': return 'link'
      case 'BUTTON': case 'SUMMARY': return 'button'
      case 'TEXTAREA': return 'textbox'
      case 'SELECT': return 'select'
      case 'INPUT': {
        const t = (el as HTMLInputElement).type
        if (t === 'checkbox' || t === 'radio') return t
        if (t === 'submit' || t === 'button' || t === 'reset' || t === 'image') return 'button'
        if (t === 'password') return 'password-field'
        return t === 'text' ? 'textbox' : `textbox(${t})`
      }
      default: return 'clickable'
    }
  }

  const labelOf = (el: HTMLElement): string => {
    const aria = el.getAttribute('aria-label')
    if (aria) return aria
    const by = el.getAttribute('aria-labelledby')
    if (by) {
      const t = by.split(/\s+/).map((id) => document.getElementById(id)?.innerText ?? '').join(' ')
      if (t.trim()) return t
    }
    const field = el as HTMLInputElement
    if (el instanceof HTMLInputElement && /^(submit|button|reset)$/.test(el.type) && el.value) return el.value
    if (field.labels && field.labels.length) return field.labels[0].innerText
    const text = el.innerText
    if (text && text.trim()) return text
    return (
      field.placeholder || el.title || el.querySelector('img')?.alt || (el as HTMLImageElement).alt ||
      field.name || (field.type === 'submit' ? field.value : '') || ''
    )
  }

  const elements: PageElement[] = ordered.map(({ el, inView }, i) => {
    const id = firstId + i
    el.setAttribute('data-spidy-id', String(id))
    const role = roleOf(el)
    const extras: string[] = []
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) extras.push(el.checked ? 'checked' : 'unchecked')
      else if (isSecretField(el)) extras.push(el.value ? 'value=(hidden)' : 'empty')
      else if (role.startsWith('textbox')) extras.push(`value="${clean(el.value, 40)}"`)
    }
    if (el instanceof HTMLSelectElement) {
      const opts = Array.from(el.options).slice(0, 12).map((o) => clean(o.text, 25))
      extras.push(`selected="${clean(el.selectedOptions[0]?.text, 25)}" options=[${opts.join(' | ')}]`)
    }
    // Addresses of off-screen links cost a lot of tokens; the label is enough to click them.
    if (el instanceof HTMLAnchorElement && el.href && (allLinks || inView)) {
      try {
        const u = new URL(el.href)
        extras.push('→ ' + clean(u.origin === location.origin ? u.pathname + u.search : u.host + u.pathname, 60))
      } catch { /* ignore */ }
    }
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') extras.push('disabled')
    const expanded = el.getAttribute('aria-expanded')
    if (expanded) extras.push(expanded === 'true' ? 'expanded' : 'collapsed')
    return { id, role, label: clean(labelOf(el), 80), extra: extras.join(' '), inView }
  })

  // When several elements share a label (e.g. many "Add to cart" buttons), say what each one belongs to.
  const counts = new Map<string, number>()
  for (const e of elements) counts.set(e.label, (counts.get(e.label) ?? 0) + 1)
  elements.forEach((e, i) => {
    if (!e.label || (counts.get(e.label) ?? 0) < 2) return
    let node: HTMLElement | null = ordered[i].el.parentElement
    for (let depth = 0; node && depth < 5; depth++, node = node.parentElement) {
      const line = (node.innerText ?? '').split('\n').map((l) => l.trim()).find((l) => l && l !== e.label)
      if (line) {
        e.extra = `${e.extra ? e.extra + ' ' : ''}(for "${clean(line, 50)}")`
        break
      }
    }
  })

  // innerText skips shadow DOM, so add the text of open shadow roots too.
  const shadowText: string[] = []
  const walker = document.createTreeWalker(document.body ?? document.documentElement, NodeFilter.SHOW_ELEMENT)
  for (let n = walker.nextNode(); n && shadowText.length < 50; n = walker.nextNode()) {
    const sr = (n as Element).shadowRoot
    if (!sr) continue
    for (const child of Array.from(sr.children)) {
      if (child instanceof HTMLElement && !['STYLE', 'SCRIPT', 'LINK'].includes(child.tagName)) {
        const t = child.innerText?.trim()
        if (t) shadowText.push(t)
      }
    }
  }
  const fullText = [document.body?.innerText ?? '', ...shadowText].join('\n').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim()
  const doc = document.scrollingElement ?? document.documentElement
  const maxScroll = Math.max(doc.scrollHeight - vh, 0)
  const pct = maxScroll ? Math.round((doc.scrollTop / maxScroll) * 100) : 100
  return {
    url: location.href,
    title: document.title,
    elements,
    hiddenCount: candidates.length - ordered.length,
    text: fullText.length > maxText ? fullText.slice(0, maxText) + '\n…(text truncated)' : fullText,
    scroll: maxScroll ? `${pct}% down (page is ${Math.round(doc.scrollHeight / vh)} screens tall)` : 'whole page fits on screen',
  }
}

export async function performAction(req: ActionRequest, secret: SecretPatterns): Promise<ActionResult> {
  const find = (): HTMLElement | null => {
    if (req.id == null) return null
    const sel = `[data-spidy-id="${req.id}"]`
    const search = (root: Document | ShadowRoot): HTMLElement | null => {
      const hit = root.querySelector(sel) as HTMLElement | null
      if (hit) return hit
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const sr = (n as Element).shadowRoot
        const inner = sr && search(sr)
        if (inner) return inner
      }
      return null
    }
    return search(document)
  }

  const isSecretField = (f: HTMLInputElement): boolean => {
    const hint = [f.name, f.id, f.getAttribute('aria-label'), f.placeholder, ...Array.from(f.labels ?? []).map((l) => l.textContent)].join(' ')
    return f.type === 'password' || new RegExp(secret.autocomplete, 'i').test(f.getAttribute('autocomplete') ?? '') || new RegExp(secret.hint, 'i').test(hint)
  }

  const describe = (el: HTMLElement): LiveElement => {
    const input = el as HTMLInputElement
    const role = el.getAttribute('role') ?? ''
    const type = (input.type ?? '').toString().toLowerCase()
    const buttonInput = el.tagName === 'INPUT' && /^(submit|button|reset|image)$/.test(type)
    const field = el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && !buttonInput)
    const button = buttonInput || el.tagName === 'BUTTON' || el.tagName === 'SUMMARY' || role === 'button' || role === 'menuitem' || (!field && el.tagName !== 'A' && el.hasAttribute('onclick'))
    const kind: LiveElement['kind'] = el === document.body || el === document.documentElement ? 'none' : /^I?FRAME$/.test(el.tagName) ? 'frame' : field ? 'field' : button ? 'button' : el.tagName === 'A' ? 'link' : 'other'
    const tidy = (list: (string | null | undefined)[]) => [...new Set(list.map((t) => (t ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)).filter(Boolean))]
    const namesOf = (n: HTMLElement) => [
      n.getAttribute('aria-label'),
      ...(n.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.innerText),
      n.innerText,
      n.tagName === 'INPUT' ? (n as HTMLInputElement).value || (n as HTMLInputElement).alt : '',
      n.title,
      ...Array.from(n.querySelectorAll('[aria-label],[title],img[alt],svg title')).slice(0, 8).map((c) => c.getAttribute('aria-label') || c.getAttribute('title') || c.getAttribute('alt') || c.textContent),
    ]
    const texts = kind === 'none' ? [] : field
      ? tidy([el.getAttribute('aria-label'), ...Array.from(input.labels ?? []).map((l) => l.innerText), input.placeholder, el.title, input.name])
      : tidy(namesOf(el))
    const form = kind === 'none' ? null : (input.form ?? el.closest('form'))
    const submits = form ? (Array.from(form.elements) as HTMLInputElement[]).filter((b) => b.type === 'submit' || b.type === 'image') : []
    const isSubmit = !!form && (type === 'submit' || type === 'image')
    const looksLikeSearch = (t: string) => /(^|[^e])search|query|^q$|^(find|filter)\b|suche|buscar|recherche|खोज|தேடு/i.test(t)
    const search =
      !el.isContentEditable &&
      (type === 'search' || role === 'searchbox' || !!el.closest('[role=search]') || /search/i.test(form?.getAttribute('action') ?? '') ||
        (field ? [...texts, el.id] : texts).some(looksLikeSearch))
    const method = (isSubmit && input.getAttribute('formmethod')) || form?.getAttribute('method') || 'get'
    const live = { kind, role, texts, search, postsForm: isSubmit && method.toLowerCase() === 'post', submitTexts: tidy(submits.flatMap(namesOf)), secret: field && isSecretField(input) }
    return { ...live, url: location.href, sig: JSON.stringify([el.tagName, type, live]) }
  }

  /** The focused element, looking inside open shadow roots. */
  const focused = (): HTMLElement => {
    let a = document.activeElement
    while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement
    return (a as HTMLElement | null) ?? document.body
  }

  if (req.kind === 'inspect' || req.expect != null) {
    const target = req.id == null ? focused() : find()
    if (!target) return { ok: false, message: `Element [${req.id}] no longer exists. Call read_page to get fresh element numbers.` }
    const live = describe(target)
    if (req.expect != null && live.sig !== req.expect)
      return { ok: false, message: 'The page changed this element after it was checked, so Spidy did not touch it. Call read_page to see what it is now.' }
    if (req.kind === 'inspect') return { ok: true, message: 'inspected', live }
  }

  if (req.kind === 'scroll') {
    const el = find()
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior })
      return { ok: true, message: `Scrolled element [${req.id}] into view.` }
    }
    const doc = document.scrollingElement ?? document.documentElement
    const step = window.innerHeight * 0.8
    if (req.direction === 'top') doc.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
    else if (req.direction === 'bottom') doc.scrollTo({ top: doc.scrollHeight, behavior: 'instant' as ScrollBehavior })
    else window.scrollBy({ top: req.direction === 'up' ? -step : step, behavior: 'instant' as ScrollBehavior })
    return { ok: true, message: `Scrolled ${req.direction ?? 'down'}.` }
  }

  if (req.kind === 'key') {
    const target = focused()
    const init = { key: req.key, bubbles: true, cancelable: true }
    const down = target.dispatchEvent(new KeyboardEvent('keydown', init))
    target.dispatchEvent(new KeyboardEvent('keyup', init))
    if (down && req.key === 'Enter' && (target.tagName === 'TEXTAREA' || target.isContentEditable)) {
      // As in a real browser: Enter adds a line here, it does not submit the form.
      if (target.tagName === 'TEXTAREA') {
        const area = target as HTMLTextAreaElement
        area.setRangeText('\n', area.selectionStart, area.selectionEnd, 'end')
        area.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertLineBreak' }))
      } else document.execCommand('insertParagraph')
      return { ok: true, message: 'Pressed Enter: it added a new line.' }
    }
    if (down && req.key === 'Enter') {
      const form = (target as HTMLInputElement).form
      if (form) form.requestSubmit()
    }
    return { ok: true, message: `Pressed ${req.key}.` }
  }

  const el = find()
  if (!el) return { ok: false, message: `Element [${req.id}] no longer exists. Call read_page to get fresh element numbers.` }
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' as ScrollBehavior })

  if (req.kind === 'locate') {
    const r = el.getBoundingClientRect()
    return { ok: true, message: 'located', x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }

  if (req.kind === 'prepare_type') {
    const input = el as HTMLInputElement
    if (isSecretField(input)) {
      return { ok: false, message: 'BLOCKED: this is a password, payment, ID or one-time-code field. Spidy never types these. Ask the user to fill it in themselves.' }
    }
    el.focus()
    if (req.clear !== false) {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.select()
      else if (el.isContentEditable) document.execCommand('selectAll', false)
    }
    const r = el.getBoundingClientRect()
    return { ok: true, message: 'ready', x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }

  if (req.kind === 'click') {
    if ((el as HTMLButtonElement).disabled) return { ok: false, message: `Element [${req.id}] is disabled.` }
    const r = el.getBoundingClientRect()
    const opts = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, view: window }
    el.dispatchEvent(new PointerEvent('pointerdown', opts))
    el.dispatchEvent(new MouseEvent('mousedown', opts))
    el.focus({ preventScroll: true })
    el.dispatchEvent(new PointerEvent('pointerup', opts))
    el.dispatchEvent(new MouseEvent('mouseup', opts))
    el.click()
    return { ok: true, message: `Clicked [${req.id}].` }
  }

  if (req.kind === 'type') {
    const input = el as HTMLInputElement
    if (isSecretField(input)) {
      return { ok: false, message: 'BLOCKED: this is a password, payment, ID or one-time-code field. Spidy never types these. Ask the user to fill it in themselves.' }
    }
    el.focus()
    const text = req.text ?? ''
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
      const next = req.clear === false ? el.value + text : text
      if (setter) setter.call(el, next)
      else el.value = next
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
      if (el.value !== next) return { ok: false, message: 'The field rejected or changed the value. Check the field before continuing.' }
    } else if (el.isContentEditable) {
      if (req.clear !== false) document.execCommand('selectAll', false)
      document.execCommand('insertText', false, text)
    } else {
      return { ok: false, message: `Element [${req.id}] is not a text field.` }
    }
    if (req.submit) {
      const init = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }
      const notHandled = el.dispatchEvent(new KeyboardEvent('keydown', init))
      el.dispatchEvent(new KeyboardEvent('keypress', init))
      el.dispatchEvent(new KeyboardEvent('keyup', init))
      if (notHandled && !(el instanceof HTMLInputElement))
        return { ok: true, message: `Typed "${text}" into [${req.id}]. Enter does not submit this box, so if it still needs sending, click its button.` }
      const form = (el as HTMLInputElement).form
      if (notHandled && form) form.requestSubmit()
      return { ok: true, message: `Typed "${text}" into [${req.id}] and pressed Enter.` }
    }
    return { ok: true, message: `Typed "${text}" into [${req.id}].` }
  }

  if (req.kind === 'select') {
    if (!(el instanceof HTMLSelectElement)) return { ok: false, message: `Element [${req.id}] is not a dropdown. Click it instead.` }
    const want = (req.value ?? '').toLowerCase().trim()
    const opt =
      Array.from(el.options).find((o) => o.value.toLowerCase() === want || o.text.toLowerCase().trim() === want) ??
      Array.from(el.options).find((o) => o.text.toLowerCase().includes(want))
    if (!opt) return { ok: false, message: `No option matching "${req.value}". Options: ${Array.from(el.options).map((o) => o.text.trim()).join(', ')}` }
    el.value = opt.value
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    if (el.value !== opt.value) return { ok: false, message: 'The selection did not persist.' }
    return { ok: true, message: `Selected "${opt.text.trim()}" in [${req.id}].` }
  }

  return { ok: false, message: `Unknown action ${req.kind}` }
}
