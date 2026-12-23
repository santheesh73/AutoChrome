// The animated panel in the hero. Pauses off-screen; shows a still final frame for people who prefer reduced motion.
(() => {
  const chat = document.getElementById('demo-chat')
  if (!chat) return
  const typed = document.getElementById('demo-typed')
  const sendBtn = document.getElementById('demo-send')
  const box = typed.parentElement
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  let visible = true
  const el = (cls, text) => { const n = document.createElement('div'); n.className = cls; if (text) n.textContent = text; return n }
  const add = (n, parent = chat) => { parent.append(n); return n }

  /** Waits, but only counts time while the demo is on screen. */
  const wait = (ms) => {
    if (still) return Promise.resolve()
    return new Promise((done) => {
      let left = ms, last = performance.now()
      const tick = (now) => { if (visible && !document.hidden) left -= Math.min(now - last, 100); last = now; left <= 0 ? done() : requestAnimationFrame(tick) }
      requestAnimationFrame(tick)
    })
  }

  async function type(text) {
    box.classList.add('typing')
    if (!still) for (const c of text) { typed.textContent += c; await wait(38) }
    await wait(300); sendBtn.classList.add('press'); await wait(140); sendBtn.classList.remove('press')
    typed.textContent = ''; box.classList.remove('typing')
    add(el('d-user', text))
  }
  async function think(ms) {
    if (still) return
    const d = add(el('d-dots')); d.append(document.createElement('i'), document.createElement('i'), document.createElement('i'))
    await wait(ms); d.remove()
  }
  const CHECK = '<svg class="d-check" viewBox="0 0 24 24"><path d="M5 12.5 10 17 19 7"/></svg>'
  async function steps(labels) {
    const card = add(el('d-steps'))
    for (const label of labels) {
      const row = add(el('d-step'), card)
      const icon = document.createElement('span'); icon.className = 'd-spin'
      const text = document.createElement('span'); text.textContent = label
      row.append(icon, text)
      await wait(900); icon.className = ''; icon.innerHTML = CHECK
    }
    await wait(250)
  }
  async function say(text) {
    const n = add(el('d-text'))
    for (const w of text.split(' ')) { n.textContent += (n.textContent ? ' ' : '') + w; await wait(70) }
  }
  async function approval() {
    const card = add(el('d-approve wait'))
    const tag = document.createElement('small'); tag.textContent = 'APPROVAL NEEDED'
    const title = document.createElement('b'); title.textContent = 'Click “Buy now” for “Laptop Alpha”'
    const row = el('d-row')
    const allow = document.createElement('span'); allow.className = 'd-allow'; allow.textContent = 'Allow'
    const deny = document.createElement('span'); deny.className = 'd-deny'; deny.textContent = 'Deny'
    row.append(allow, deny); card.append(tag, title, row)
    await wait(2200); deny.classList.add('press'); await wait(260)
    card.classList.remove('wait'); row.replaceWith(el('d-text', 'You denied this.'))
  }

  async function play() {
    chat.replaceChildren()
    await wait(700)
    await type('Find the cheapest laptop here'); await think(700)
    await steps(['Read page', 'Type “laptop” into Search + Enter'])
    await say('Laptop Alpha is the cheapest, at ₹54,999.')
    await wait(1100)
    await type('Buy it'); await think(500)
    await approval()
    await say("Okay, I didn't buy anything.")
    chat.dataset.done = '1'
    if (still) return
    await wait(3500); chat.classList.add('fade'); await wait(450); chat.classList.remove('fade')
    return play()
  }
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(chat)
  void play()
})()
