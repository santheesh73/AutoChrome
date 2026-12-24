// Serves ./site and checks the install button for Chrome, Firefox and mobile; writes screenshots to store/site-*.png
import http from 'node:http'
import { readFileSync, existsSync, mkdirSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { loadPlaywright } from './pw.mjs'

const root = resolve('site')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.zip': 'application/zip' }
const server = http.createServer((req, res) => {
  const p = join(root, new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html'))
  if (!p.startsWith(root) || !existsSync(p)) return res.writeHead(404).end('nope')
  res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }).end(readFileSync(p))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const url = `http://127.0.0.1:${server.address().port}/`
const { chromium } = await loadPlaywright()
const browser = await chromium.launch()
let failed = 0
const check = async (name, fn) => { try { await fn(); console.log('  ✓', name) } catch (e) { failed++; console.log('  ✗', name, '—', e.message) } }
const assert = (c, m) => { if (!c) throw new Error(m) }
mkdirSync('store', { recursive: true })

const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true })
const page = await desktop.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
await page.goto(url)
await check('page loads with no console errors and all images', async () => {
  assert(errors.length === 0, errors.join('; '))
  const broken = await page.evaluate(() => [...document.images].filter((i) => i.loading !== 'lazy' && !i.naturalWidth).map((i) => i.src))
  assert(!broken.length, `broken images: ${broken}`)
})
await check('"Add to Chrome" downloads the zip and shows the 4 install steps', async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#hero-install').click()])
  assert(dl.suggestedFilename() === 'spidy-extension.zip', dl.suggestedFilename())
  const path = await dl.path()
  assert(readFileSync(path).subarray(0, 2).toString() === 'PK', 'download is not a zip')
  await page.locator('#install-dialog[open]').waitFor({ timeout: 3000 })
  assert((await page.locator('.install-steps li').count()) === 4, 'expected 4 steps')
  await page.screenshot({ path: 'store/site-dialog.png' })
  await page.keyboard.press('Escape')
  await page.locator('#install-dialog[open]').waitFor({ state: 'detached', timeout: 3000 })
})
await check('with a store address configured, the button links to the store', async () => {
  const p = await desktop.newPage()
  await p.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.SPIDY_CONFIG={STORE_URL:'https://chromewebstore.google.com/detail/spidy/abc',ZIP_URL:'download/spidy-extension.zip'}` }))
  await p.goto(url)
  assert((await p.locator('#hero-install').getAttribute('href')).includes('chromewebstore'), 'not linked to the store')
  assert((await p.locator('#hero-install').textContent()).includes('Add to Chrome'), 'label')
  await p.close()
})
await check('the button still works if config.js fails to load', async () => {
  const p = await desktop.newPage()
  const problems = []
  p.on('pageerror', (e) => problems.push(e.message))
  await p.route('**/config.js', (r) => r.abort())
  await p.goto(url)
  await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.locator('#hero-install').click()])
  assert(!problems.length, problems.join('; '))
  await p.close()
})
await check('hero demo plays the whole flow (steps, approval, deny)', async () => {
  await page.evaluate(() => scrollTo(0, 0))
  await page.waitForFunction(() => document.getElementById('demo-chat').textContent.includes('APPROVAL NEEDED'), null, { timeout: 30000 })
  assert((await page.locator('.demo-head').boundingBox()).height < 70, 'demo header is too tall')
  await page.waitForTimeout(600)
  await page.screenshot({ path: 'store/site-demo.png' })
  await page.waitForFunction(() => document.getElementById('demo-chat').textContent.includes("didn't buy anything"), null, { timeout: 15000 })
})
await check('sections appear as you scroll to them', async () => {
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 300) { scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 60)) } })
  await page.waitForTimeout(1300)
  const hidden = await page.evaluate(() => [...document.querySelectorAll('.reveal')].filter((n) => getComputedStyle(n).opacity !== '1').map((n) => n.outerHTML.slice(0, 80)))
  assert(!hidden.length, `stayed hidden: ${hidden.join(' | ')}`)
})
await check('reduced motion: demo shows its finished state at once, nothing is hidden', async () => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' })
  const p = await ctx.newPage(); await p.goto(url)
  await p.waitForFunction(() => document.getElementById('demo-chat').dataset.done === '1', null, { timeout: 2000 })
  assert(await p.evaluate(() => [...document.querySelectorAll('.reveal')].every((n) => getComputedStyle(n).opacity === '1')), 'content hidden')
  await ctx.close()
})
assert(errors.length === 0, 'console errors: ' + errors.join('; '))
await page.screenshot({ path: 'store/site-desktop.png', fullPage: true })

const ff = await browser.newContext({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0' })
const fp = await ff.newPage(); await fp.goto(url)
await check('Firefox visitors see "not available" instead of a broken install', async () => {
  assert((await fp.locator('#hero-install').textContent()).includes('Firefox'), 'label')
  await fp.locator('#hero-install').click()
  assert(!(await fp.locator('#install-dialog[open]').count()), 'dialog opened')
})
const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1' })
const mp = await mob.newPage(); await mp.goto(url)
await check('mobile: no sideways scroll, and tells people to use a computer', async () => {
  assert(await mp.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow')
  assert((await mp.locator('#hero-install').textContent()).includes('desktop'), 'label')
  await mp.screenshot({ path: 'store/site-mobile.png', fullPage: false })
})
await browser.close(); server.close()
console.log(failed ? `${failed} failed` : 'All site checks passed'); process.exit(failed ? 1 : 0)
