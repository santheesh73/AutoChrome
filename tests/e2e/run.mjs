// End-to-end test: loads the built extension into Chromium and drives the side panel
// against a local test shop and a scripted fake Groq API (no real API key needed).
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { loadPlaywright } from '../../scripts/pw.mjs'
import { requests, startServer } from './mock-server.mjs'

const { chromium } = await loadPlaywright()
const dist = resolve('dist')
const shots = resolve('docs')
mkdirSync(shots, { recursive: true })

const server = await startServer()
const base = `http://127.0.0.1:${server.address().port}`
const profile = mkdtempSync(join(tmpdir(), 'spidy-e2e-'))
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: true,
  viewport: { width: 420, height: 780 },
  deviceScaleFactor: 2,
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
})

let failures = 0
async function check(name, fn) {
  const t = Date.now()
  try {
    await fn()
    console.log(`  ✓ ${name} (${Date.now() - t}ms)`)
  } catch (e) {
    failures++
    console.log(`  ✗ ${name}\n    ${e.message.split('\n').slice(0, 4).join('\n    ')}`)
  }
}

try {
  const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  const extId = new URL(sw.url()).host

  // The options page opens on install. Use it for the "no key" check, then save fake settings.
  let options = context.pages().find((p) => p.url().includes('/options/'))
  if (!options) {
    options = await context.newPage()
    await options.goto(`chrome-extension://${extId}/src/options/index.html`)
  }
  await options.waitForLoadState()

  const shop = context.pages().find((p) => !p.url().startsWith('chrome-extension')) ?? (await context.newPage())
  await shop.goto(`${base}/shop.html`)

  const panel = await context.newPage()
  await panel.goto(`chrome-extension://${extId}/src/sidepanel/index.html`)

  console.log('Spidy e2e')
  await check('panel shows the empty state and asks for a key', async () => {
    await panel.getByText("Hi, I'm Spidy").waitFor({ timeout: 5000 })
    await panel.getByText('Spidy needs a Groq API key').waitFor({ timeout: 5000 })
  })

  await check('options page validates the key and lists models', async () => {
    await options.getByPlaceholder('gsk_…').fill('test-key')
    await options.getByText('Advanced').click()
    await options.locator('#base').fill(`${base}/v1`)
    await options.getByRole('button', { name: 'Save' }).click()
    await options.getByText('Key works — 2 models available').waitFor({ timeout: 5000 })
    await options.screenshot({ path: join(shots, 'options.png') })
  })

  const ask = async (text) => {
    await panel.getByLabel('Message Spidy').fill(text)
    await panel.getByLabel('Message Spidy').press('Enter')
  }
  const idle = () => panel.getByRole('button', { name: 'Send' }).waitFor({ timeout: 20000 })

  await check('streams a plain reply', async () => {
    await panel.getByText('Spidy needs a Groq API key').waitFor({ state: 'detached', timeout: 5000 })
    await ask('hello')
    await panel.getByText('I live in your browser').waitFor({ timeout: 10000 })
    await idle()
  })

  await check('reads the page, types a search, and reports results', async () => {
    await ask('Search this shop for a laptop')
    await panel.getByText('The cheapest is').waitFor({ timeout: 20000 })
    await idle()
    if (!shop.url().includes('/results?q=laptop')) throw new Error(`shop is at ${shop.url()}`)
    await panel.getByText('Type "laptop" into "Search products" + Enter').waitFor({ timeout: 2000 })
    await panel.getByText('₹54,999').waitFor({ timeout: 2000 })
    await panel.screenshot({ path: join(shots, 'search.png') })
  })

  await check('asks before a risky click, and respects Deny', async () => {
    await ask('Buy the first laptop')
    await panel.getByText('Approval needed').last().waitFor({ timeout: 15000 })
    await panel.screenshot({ path: join(shots, 'approval.png') })
    await panel.getByRole('button', { name: 'Deny' }).click()
    await panel.getByText("I didn't buy anything").waitFor({ timeout: 15000 })
    await idle()
    const status = await shop.locator('#status').textContent()
    if (status) throw new Error(`page shows "${status}" — the click happened`)
  })

  await check('lists open tabs', async () => {
    await ask('What tabs do I have open?')
    await panel.getByText(/You have \*?\*?\d/).or(panel.getByText(/tabs? open/)).first().waitFor({ timeout: 15000 })
    await idle()
  })

  await check('sends only the newest page snapshot to the model', async () => {
    const lastReq = requests[requests.length - 1]
    const full = lastReq.messages.filter((m) => m.role === 'tool' && m.content.includes('<page_snapshot>')).length
    if (full > 1) throw new Error(`${full} full snapshots in one request`)
    if (!lastReq.tools?.some((t) => t.function.name === 'read_page')) throw new Error('tools missing')
  })

  await check('conversation survives closing and reopening the panel', async () => {
    await panel.waitForTimeout(500)
    await panel.reload()
    await panel.getByText('The cheapest is').waitFor({ timeout: 5000 })
  })

  await check('Stop button appears while working', async () => {
    await ask('Search this shop for a laptop')
    await panel.getByRole('button', { name: 'Stop' }).waitFor({ timeout: 5000 })
    await idle()
  })
} finally {
  await context.close()
  server.close()
  rmSync(profile, { recursive: true, force: true })
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
