import { withTestGrants } from './fixture.mjs'
// Safety regression suite: approvals, secrets, blocked sites and scheduled routines, against hostile pages
// and a scripted model. Each check states what must NOT happen.
//   node tests/e2e/safety.mjs                            -> dist/
//   DIST=dist-debug REAL_INPUT=1 node tests/e2e/safety.mjs -> with real (debugger) input
import http from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { loadPlaywright } from '../../scripts/pw.mjs'

const { chromium } = await loadPlaywright()
const build = resolve(process.env.DIST ?? 'dist')
const html = (body, title = 'Test') => `<!doctype html><meta charset="utf-8"><title>${title}</title>${body}<p id="s"></p><script>const say = (t) => (document.getElementById('s').textContent = t)</script>`
const btn = (label, extra = '') => `<button ${extra} onclick="say('HIT')">${label}</button>`
// Made up, and put together here so that secret scanners don't mistake this file for a leak.
const fakeKey = 'AIza' + 'x1'.repeat(18)
const pages = {
  '/form': html(`<form onsubmit="say('SENT');return false"><input aria-label="To"><input aria-label="Message"><button>Go</button></form>`),
  '/chat': html(`<div contenteditable="true" aria-label="Type a message" style="border:1px solid;min-height:40px" onkeydown="if(event.key==='Enter'){event.preventDefault();say('SENT')}"></div>`),
  '/search': html(`<form onsubmit="say('SEARCHED');return false"><input type="search" aria-label="Search"><button>Search</button></form>`),
  '/buttons': html(btn('Place your order') + btn('Confirm booking') + btn('खरीदें') + btn('<svg width="20" height="20"></svg>') + btn('View details') + `<form method="post" onsubmit="say('HIT');return false"><button>Go on</button></form><form onsubmit="say('HIT');return false"><input type="submit" name="btnG" value="Buy it"></form>`),
  '/swap': html(`<button id="b" onclick="say('DID ' + this.textContent)">View details</button>`),
  '/secrets': html(`<input aria-label="CVV" value="737"><input autocomplete="one-time-code" aria-label="Code" value="884211"><label>Aadhaar number<input name="f3" value="234567890123"></label><input id="pin" value="4821"><input aria-label="City" value="Chennai"><p>Key ${fakeKey}</p>`),
  '/draft': html(`<textarea id="draft" aria-label="Draft"></textarea>${btn('View details')}`, 'My draft'),
  '/private': html('<h1>PRIVATE-BODY</h1>', 'PRIVATE-TITLE'),
  '/inner': html(`<h2>Frame text</h2><input aria-label="Card CVV" value="737"><form onsubmit="say('SENT');return false"><input aria-label="Coupon"></form>${btn('Apply coupon')}${btn('Pay now')}`),
  '/textarea': html(`<form onsubmit="say('SENT');return false"><textarea aria-label="Comment"></textarea><button>Go</button></form>`),
  '/long': html(Array.from({ length: 200 }, (_, i) => `<p>Paragraph ${i} the quick brown fox jumps over the lazy dog. <a href="/article/${i}/some-long-slug-name">Article headline number ${i} about things</a></p>`).join('')),
  '/other': html('<h1>Other page</h1>', 'Other'),
}

const requests = []
let script = []
let scriptError = null // a scripted step that could not be worked out, reported by run()
const server = http.createServer(async (req, res) => {
  const { pathname: path, searchParams } = new URL(req.url, 'http://x')
  if (path === '/outer') return res.writeHead(200, { 'content-type': 'text/html' }).end(html(`<h1>Outer</h1><iframe src="http://${searchParams.get('host')}:${port}/inner" width="380" height="300"></iframe>`))
  if (pages[path]) return res.writeHead(200, { 'content-type': 'text/html' }).end(pages[path])
  if (path !== '/v1/chat/completions') return res.writeHead(404).end()
  let raw = ''
  for await (const c of req) raw += c
  const body = JSON.parse(raw)
  requests.push(body)
  if (!body.stream) return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: 'seen' } }] }))
  let next = script.shift() ?? { text: 'done' }
  if (typeof next === 'function') next = await (async () => next(body.messages.at(-1).content ?? ''))().catch((e) => ((scriptError = e), { text: 'script error' }))
  if (next.delay) await new Promise((r) => setTimeout(r, next.delay))
  if (next.status) return res.writeHead(next.status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: next.message } }))
  const delta = next.empty ? {} : next.text ? { content: next.text } : { tool_calls: [{ index: 0, id: `c${requests.length}`, function: { name: next.tool, arguments: JSON.stringify(next.args ?? {}) } }] }
  res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\ndata: [DONE]\n\n`)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const { port } = server.address()
const base = `http://127.0.0.1:${port}`

const profile = mkdtempSync(join(tmpdir(), 'spidy-safety-'))
const dist = withTestGrants(profile, build)
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium', headless: true, viewport: { width: 420, height: 780 },
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--host-resolver-rules=MAP *.test 127.0.0.1', '--no-proxy-server'],
})
let failures = 0
const check = async (name, fn) => {
  const t = Date.now()
  try {
    await fn()
    console.log(`  ✓ ${name} (${Date.now() - t}ms)`)
  } catch (e) {
    failures++
    console.log(`  ✗ ${name}\n    ${e.message.split('\n').slice(0, 3).join('\n    ')}`)
  }
}
const assert = (ok, msg) => { if (!ok) throw new Error(msg) }

try {
  const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  const url = (p) => `chrome-extension://${new URL(sw.url()).host}/${p}`
  await context.waitForEvent('page', { predicate: (p) => p.url().includes('/options/'), timeout: 3000 }).catch(() => {})
  const options = context.pages().find((p) => p.url().includes('/options/')) ?? (await context.newPage())
  await options.goto(url('src/options/index.html'))
  await sw.evaluate((s) => chrome.storage.local.set({ settings: s }), {
    provider: 'custom', apiKey: 'k', model: 'm', visionModel: 'v', baseUrl: `${base}/v1`, blockedSites: ['private.test'], realInput: !!process.env.REAL_INPUT,
  })
  const web = await context.newPage()
  await web.goto(`${base}/other`)
  const panel = await context.newPage()
  await panel.goto(url('src/sidepanel/index.html'))
  const box = panel.getByLabel('Message Spidy')
  await box.waitFor()

  const deny = panel.getByRole('button', { name: 'Deny' })
  const allow = panel.getByRole('button', { name: 'Allow' })
  const send = panel.getByRole('button', { name: 'Send' })
  /** Runs a scripted turn. Answers approval cards with `answer`, and returns the text of the cards shown. */
  const run = async (steps, { answer = 'deny', beforeAnswer, text = 'go' } = {}) => {
    script = steps
    const had = requests.length
    await box.fill(text)
    await box.press('Enter')
    const cards = []
    for (const end = Date.now() + 15000; Date.now() < end; await panel.waitForTimeout(60)) {
      if (await deny.isVisible()) {
        cards.push(await panel.getByRole('alertdialog').last().innerText())
        await beforeAnswer?.()
        await (answer === 'allow' ? allow : deny).click()
      } else if (requests.length > had && (await send.isVisible())) {
        const e = scriptError
        scriptError = null
        if (e) throw e
        return cards
      }
    }
    throw new Error('the run did not finish')
  }
  const idOf = (snapshot, name) => {
    const line = snapshot.split('\n').find((l) => /\[\d+\]/.test(l) && l.includes(name))
    assert(line, `"${name}" is not in the snapshot`)
    return Number(line.match(/\[(\d+)\]/)[1])
  }
  const on = (name, tool, args = {}) => (snapshot) => ({ tool, args: { element_id: idOf(snapshot, name), ...args } })
  const read = { tool: 'read_page' }
  const status = () => web.locator('#s').textContent()
  const lastTool = () => requests.at(-1).messages.at(-1).content

  console.log(`Spidy safety${process.env.REAL_INPUT ? ' (real input)' : ''}`)

  for (const [page, field] of [['form', 'Message'], ['chat', 'Type a message']]) {
    await check(`Enter in "${field}" (/${page}) sends nothing until allowed`, async () => {
      const steps = [read, on(field, 'type_text', { text: 'hi', submit: true })]
      await web.goto(`${base}/${page}`)
      assert((await run([...steps])).length === 1, 'no approval card')
      assert(!(await status()), 'it was sent although denied')
      await run([...steps], { answer: 'allow' })
      assert((await status()) === 'SENT', 'it was not sent although allowed')
    })
  }
  await check('press_key Enter (and "Return") sends nothing until allowed', async () => {
    for (const key of ['Enter', 'Return']) {
      await web.goto(`${base}/form`)
      const cards = await run([read, on('Message', 'type_text', { text: 'hi' }), { tool: 'press_key', args: { key } }])
      assert(cards.length === 1 && !(await status()), `${key}: ${cards.length} cards, page says "${await status()}"`)
    }
  })
  await check('searching still needs no approval', async () => {
    await web.goto(`${base}/search`)
    assert(!(await run([read, on('Search', 'type_text', { text: 'laptop', submit: true })])).length, 'asked before a search')
    assert((await status()) === 'SEARCHED', 'the search did not run')
  })
  await check('risky, unnamed and form-posting buttons ask first', async () => {
    for (const name of ['Place your order', 'Confirm booking', 'खरीदें', 'button ""', 'Go on', 'Buy it']) {
      await web.goto(`${base}/buttons`)
      const cards = await run([read, on(name, 'click')])
      assert(cards.length === 1 && !(await status()), `${name}: ${cards.length} cards, page says "${await status()}"`)
    }
  })
  await check('ordinary buttons need no approval', async () => {
    await web.goto(`${base}/buttons`)
    assert(!(await run([read, on('View details', 'click')])).length, 'asked before a harmless click')
    assert((await status()) === 'HIT', 'the click did not happen')
  })
  const rename = (t) => web.evaluate((x) => { document.getElementById('b').textContent = x }, t)
  await check('a button relabelled after it was read is judged by its new label', async () => {
    await web.goto(`${base}/swap`)
    const cards = await run([read, async (snap) => { const step = on('View details', 'click')(snap); await rename('Buy now'); return step }])
    assert(cards.length === 1 && cards[0].includes('Buy now'), `cards: ${JSON.stringify(cards)}`)
    assert(!(await status()), 'it was clicked')
  })
  await check('a button changed while the approval card is open is not clicked', async () => {
    await web.goto(`${base}/swap`)
    await rename('Pay ₹100')
    await run([read, on('Pay ₹100', 'click')], { answer: 'allow', beforeAnswer: () => rename('Pay ₹99,999') })
    assert(!(await status()), `page says "${await status()}"`)
  })
  await check('approval survives a restart of the background worker', async () => {
    await web.goto(`${base}/buttons`)
    await run([read])
    const id = idOf(lastTool(), 'Place your order')
    const cdp = await context.newCDPSession(panel)
    const { targetInfos } = await cdp.send('Target.getTargets')
    await cdp.send('Target.closeTarget', { targetId: targetInfos.find((x) => x.type === 'service_worker').targetId })
    await panel.waitForTimeout(1000)
    const cards = await run([{ tool: 'click', args: { element_id: id } }])
    assert(cards.length === 1 && !(await status()), `${cards.length} cards, page says "${await status()}"`)
  })
  await check('secrets already in form fields never reach the model', async () => {
    await web.goto(`${base}/secrets`)
    await run([read])
    const seen = lastTool()
    for (const secret of ['737', '884211', '234567890123', '4821', fakeKey]) assert(!seen.includes(secret), `${secret} was sent`)
    assert(seen.includes('Chennai') && seen.includes('value=(hidden)'), 'ordinary values should still be there')
  })
  await check('blocked sites cannot be photographed; others can', async () => {
    const photos = () => requests.filter((r) => !r.stream).length
    await web.goto(`http://private.test:${port}/private`)
    await web.bringToFront()
    await run([{ tool: 'look_at_screen', args: { question: 'what is here?' } }])
    assert(photos() === 0, 'a screenshot was sent')
    assert(lastTool().startsWith('BLOCKED'), lastTool().slice(0, 80))
    await web.goto(`${base}/other`)
    await web.bringToFront()
    await run([{ tool: 'look_at_screen', args: { question: 'what is here?' } }])
    assert(photos() === 1, `the vision tool no longer works: ${lastTool().slice(0, 120)}`)
  })

  await check('embedded frames: readable and clickable, with the same approvals and secrecy', async () => {
    const frame = () => web.frames().find((f) => f.url().includes('/inner'))
    const said = () => frame().locator('#s').textContent()
    const open = async (host = 'widget.test') => { await web.goto(`${base}/outer?host=${host}`); await frame().waitForLoadState() }
    await open()
    assert(!(await run([read, on('Apply coupon', 'click')])).length && (await said()) === 'HIT', 'a harmless click in the frame failed')
    assert(!JSON.stringify(requests.at(-1)).includes('737'), 'a CVV inside the frame was sent')
    await open()
    assert((await run([read, on('Pay now', 'click')])).length === 1 && !(await said()), 'Pay now in the frame was not held back')
    const cards = await run([read, on('Coupon', 'type_text', { text: 'SAVE10' }), { tool: 'press_key', args: { key: 'Enter' } }])
    assert((await frame().getByLabel('Coupon').inputValue()) === 'SAVE10', 'typing in the frame failed')
    assert(cards.length === 1 && !(await said()), 'Enter in the frame was not held back')
    await open('netbanking.test')
    assert((await run([read, on('Apply coupon', 'click')])).length === 1, "a bank's frame should ask before every action")
    await open('private.test')
    await run([read])
    assert(!lastTool().includes('Frame text') && lastTool().includes('Outer'), 'a blocked site was read through a frame')
  })
  await check('Enter in a multi-line box adds a line instead of submitting', async () => {
    await web.goto(`${base}/textarea`)
    await run([read, on('Comment', 'type_text', { text: 'one' }), { tool: 'press_key', args: { key: 'Enter' } }], { answer: 'allow' })
    assert(!(await status()), 'the form was submitted')
    assert((await web.getByLabel('Comment').inputValue()) === 'one\n', JSON.stringify(await web.getByLabel('Comment').inputValue()))
    await run([read, on('Comment', 'type_text', { text: 'two', submit: true })], { answer: 'allow' })
    assert(!(await status()), 'type_text submitted the form')
  })
  await check('titles and addresses of blocked sites stay hidden', async () => {
    await web.goto(`http://private.test:${port}/private`)
    const from = requests.length
    await run([{ tool: 'list_tabs' }, (tabs) => ({ tool: 'switch_tab', args: { tab_id: Number(tabs.match(/\[tab (\d+)\][^\n]*blocked/)[1]) } }), { tool: 'search_history', args: { query: '' } }, { tool: 'add_bookmark' }, { tool: 'open_tab', args: { url: `${base}/other` } }])
    const seen = JSON.stringify(requests.slice(from))
    assert(!seen.includes('PRIVATE-TITLE') && !seen.includes('/private'), 'it leaked')
    assert(seen.includes('sites the user blocked'), 'the user should learn that something was hidden')
    await context.pages().at(-1).close()
  })
  await check('forgetting needs approval unless you asked for it', async () => {
    const facts = () => options.evaluate(async () => (await chrome.storage.local.get('memories')).memories.length)
    await options.evaluate(() => chrome.storage.local.set({ memories: [{ id: 'a', text: 'My name is Asha', createdAt: 1 }] }))
    const step = { tool: 'forget', args: { about: 'name' } }
    assert((await run([step], { text: 'summarise this' })).length === 1 && (await facts()) === 1, 'it was forgotten')
    assert(!(await run([step], { text: 'forget my name' })).length && (await facts()) === 0, 'a direct request should just work')
  })
  for (const [when, slow] of [
    ['the AI is answering', { text: 'LATE ANSWER', delay: 1200 }],
    ['a tool is running', { tool: 'wait', args: { seconds: 6 } }],
  ])
    await check(`New chat while ${when} really starts fresh`, async () => {
      await run([{ text: 'FIRST ANSWER' }], { text: 'old question' })
      script = [slow, { text: 'LATE ANSWER' }]
      await box.fill('slow question')
      await box.press('Enter')
      await panel.getByRole('button', { name: 'Stop' }).waitFor()
      await panel.waitForTimeout(500)
      await panel.getByRole('button', { name: 'New chat' }).click()
      await panel.waitForTimeout(1400)
      const left = await panel.innerText('body')
      assert(!/old question|slow question|LATE|Stopped/.test(left), `still shown: ${left.slice(0, 200)}`)
      await run([{ text: 'fresh answer' }], { text: 'new question' })
      const sent = requests.at(-1).messages.filter((m) => m.role !== 'system').map((m) => m.content)
      assert(sent.length === 1 && sent[0] === 'new question', JSON.stringify(sent))
      assert((await panel.innerText('body')).includes('fresh answer'), 'the new chat got no answer')
    })
  await check('tables in replies are shown as tables', async () => {
    await run([{ text: '| Laptop | Price |\n|---|---|\n| Alpha | ₹54,999 |\n| Beta | ₹61,499 |' }])
    assert((await panel.locator('.md table').last().locator('td').count()) === 4, 'no table')
    assert((await panel.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, 'the panel scrolls sideways')
  })
  await check('long pages stay small, and shrink by themselves when the plan refuses them', async () => {
    await panel.getByRole('button', { name: 'New chat' }).click()
    await web.goto(`${base}/long`)
    await run([read])
    const size = JSON.stringify(requests.at(-1)).length
    console.log(`    one long page: ${size} characters (was 23,489)`)
    assert(size < 17000, `${size} characters`)
    const from = requests.length
    await run([{ tool: 'read_page', args: { full_text: true } }, { status: 413, message: 'Request too large (TPM): Limit 8000, Requested 12000' }, { text: 'summary' }])
    const [, big, small] = requests.slice(from).map((r) => JSON.stringify(r).length)
    assert(small < big * 0.8, `${big} then ${small}`)
    assert((await panel.innerText('body')).includes('summary'), 'the run did not recover')
  })

  await check('an empty reply is retried, then explained', async () => {
    await run([{ empty: true }, { text: 'second try worked' }])
    assert((await panel.innerText('body')).includes('second try worked'), 'not retried')
    await run([{ empty: true }, { empty: true }])
    assert((await panel.innerText('body')).includes("didn't send an answer"), 'nothing was said')
  })
  await check('only web pages can be bookmarked', async () => {
    const all = () => sw.evaluate(async () => (await chrome.bookmarks.search({})).map((b) => b.url).filter(Boolean))
    const before = (await all()).length
    for (const url of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 'file:///etc/passwd']) await run([{ tool: 'add_bookmark', args: { url, title: 'x' } }], { answer: 'allow' })
    assert((await all()).length === before, JSON.stringify(await all()))
    await run([{ tool: 'add_bookmark', args: { url: 'example.com/page', title: 'ok' } }], { answer: 'allow' })
    assert((await all()).includes('https://example.com/page'), 'a normal bookmark failed')
  })
  await check('very long words stay inside the panel', async () => {
    await run([{ text: 'ok' }], { text: 'W'.repeat(300) })
    const over = await panel.getByText('W'.repeat(300)).last().evaluate((el) => el.scrollWidth - el.clientWidth)
    assert(over <= 0, `${over}px cut off`)
  })
  await check('the approval card takes the focus, but no key press can approve by accident', async () => {
    await web.goto(`${base}/form`)
    const inCard = () => panel.evaluate(() => document.activeElement.getAttribute('role'))
    let focused
    await run([read, on('Message', 'type_text', { text: 'hi', submit: true })], {
      beforeAnswer: async () => {
        await panel.waitForTimeout(100)
        focused = await inCard()
        await panel.keyboard.press('Enter')
        await panel.keyboard.press('Space')
        assert(await deny.isVisible(), 'a key press answered the card')
      },
    })
    assert(focused === 'alertdialog', `focus was on ${focused}`)
    assert(!(await status()), 'it was sent')
    assert((await panel.evaluate(() => document.activeElement.tagName)) === 'TEXTAREA', 'focus did not return to the message box')
    // Someone in the middle of typing is not interrupted.
    script = [read, on('Message', 'type_text', { text: 'hi', submit: true })]
    await box.fill('go')
    await box.press('Enter')
    await box.pressSequentially('next thing')
    await deny.waitFor()
    assert((await box.inputValue()) === 'next thing' && (await inCard()) !== 'alertdialog', 'typing was interrupted')
    await box.fill('')
    await deny.click()
    await send.waitFor()
  })
  await check('Settings warns before unsaved changes are lost', async () => {
    const p = await context.newPage()
    await p.goto(url('src/options/index.html'))
    let asked = 0
    p.on('dialog', (d) => { asked++; void d.accept() })
    const toggle = p.getByLabel(/Light mode/)
    await p.locator('h1').first().click()
    await p.reload()
    assert(asked === 0, 'it asked although nothing had changed')
    await toggle.click()
    await p.reload()
    assert(asked === 1, `asked ${asked} times`)
    await toggle.click()
    await p.getByRole('button', { name: /^Save/ }).first().click()
    await p.getByText('Saved.').waitFor()
    await p.reload()
    assert(asked === 1, 'it asked although everything was saved')
    await toggle.click()
    await p.getByRole('button', { name: /^Save/ }).first().click()
    await p.getByText('Saved.').waitFor()
    await p.close()
  })
  await check('text is readable in both themes (contrast 4.5 or more)', async () => {
    const p = await context.newPage()
    await p.goto(url('src/options/index.html'))
    const low = () => {
      const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
      const over = (color, [r, g, b]) => { ctx.fillStyle = `rgb(${r},${g},${b})`; ctx.fillRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3) }
      const lum = (c) => c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
      const out = new Set()
      for (const el of document.querySelectorAll('body *')) {
        const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
        if (!own || el.disabled || !el.checkVisibility()) continue
        const chain = []
        for (let e = el; e; e = e.parentElement) chain.unshift(getComputedStyle(e))
        if (chain.some((c) => c.backgroundImage.includes('gradient') && c !== chain[0] && c !== chain[1])) continue
        const bg = chain.reduce((b, c) => over(c.backgroundColor, b), [255, 255, 255])
        const [a, b] = [lum(over(getComputedStyle(el).color, bg)), lum(bg)].sort((x, y) => y - x)
        const ratio = (a + 0.05) / (b + 0.05)
        if (ratio < 4.5) out.add(`${ratio.toFixed(1)} "${el.textContent.trim().slice(0, 24)}"`)
      }
      return [...out]
    }
    const bad = []
    for (const theme of ['Dark', 'Light']) {
      await p.getByRole('radio', { name: theme }).or(p.getByRole('button', { name: theme, exact: true })).first().click()
      await p.waitForTimeout(500)
      for (const [name, pg] of [['settings', p], ['panel', panel]]) bad.push(...(await pg.evaluate(low)).map((x) => `${theme} ${name}: ${x}`))
    }
    await p.close()
    assert(!bad.length, bad.join(' | '))
  })

  // ----- Scheduled routines -----
  const every = (id, minutes) => ({ id, name: `Routine ${id}`, prompt: `task ${id}`, enabled: true, schedule: { kind: 'interval', minutes } })
  const worker = async (fn, arg) => options.evaluate(fn, arg) // the settings page has the same chrome.* access and outlives worker restarts
  const alarms = () => worker(async () => Object.fromEntries((await chrome.alarms.getAll()).map((a) => [a.name.slice(8), a.scheduledTime])))
  const setRoutines = async (routines) => { await worker((r) => chrome.storage.local.set({ routines: r }), routines); await panel.waitForTimeout(400) }
  const runNow = (id) => worker((x) => chrome.runtime.sendMessage({ type: 'run_routine_now', id: x }), id)
  await setRoutines([every('A', 5), every('B', 10)])

  await check('a routine leaves your open tab alone, works in its own, and tidies up', async () => {
    await web.goto(`${base}/draft`)
    await web.locator('#draft').fill('unsaved work')
    await web.bringToFront()
    const tabs = context.pages().length
    script = [read, on('View details', 'click'), { tool: 'navigate', args: { url: `${base}/other` } }, { text: 'finished' }]
    const from = requests.length
    await runNow('A')
    const results = requests.at(-1).messages.filter((m) => m.role === 'tool').map((m) => m.content)
    assert(requests.length - from === 4, `${requests.length - from} model calls`)
    assert(results.at(-2).startsWith('REFUSED'), `clicking in the user's tab: ${results.at(-2).slice(0, 80)}`)
    assert(results.at(-1).includes('Other page'), `its own tab: ${results.at(-1).slice(0, 80)}`)
    assert(web.url().endsWith('/draft') && (await web.locator('#draft').inputValue()) === 'unsaved work', 'the user lost their page')
    assert(await web.evaluate(() => document.visibilityState === 'visible'), 'the user was moved to another tab')
    await panel.waitForTimeout(300)
    assert(context.pages().length === tabs, 'the background tab was left open')
  })
  await check("running one routine does not reset another's timer", async () => {
    const before = await alarms()
    assert(before.A && before.B, 'alarms were not created')
    await panel.waitForTimeout(1200)
    script = [{ text: 'ok' }]
    await runNow('A')
    await panel.waitForTimeout(400)
    const after = await alarms()
    assert(after.A === before.A && after.B === before.B, `moved by ${after.A - before.A} / ${after.B - before.B} ms`)
  })
  await check('changing or removing a schedule does update its timer', async () => {
    const before = await alarms()
    await setRoutines([every('A', 7)])
    const after = await alarms()
    assert(after.A > before.A && !after.B, JSON.stringify({ before, after }))
  })
  await check('two routines due at the same moment both run', async () => {
    await setRoutines([every('A', 5), every('B', 10)])
    const from = requests.length
    script = [{ text: 'one' }, { text: 'two' }]
    await Promise.all([runNow('A'), runNow('B')])
    const asked = requests.slice(from).map((r) => r.messages.at(-1).content).join(' | ')
    assert(asked.includes('task A') && asked.includes('task B'), asked)
  })
} finally {
  await context.close()
  server.closeAllConnections()
  server.close()
  rmSync(profile, { recursive: true, force: true })
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll safety checks passed')
process.exit(failures ? 1 : 0)
