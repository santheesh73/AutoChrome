// Live smoke test against the real Groq API. Runs the built extension in Chromium on a local
// test shop and prints what Spidy did. Needs a Groq key: either GROQ_API_KEY, or a proxy that
// injects it (then the placeholder key is replaced in flight).
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { loadPlaywright } from '../../scripts/pw.mjs'
import { requests, startServer } from './mock-server.mjs'

const { chromium } = await loadPlaywright()
const dist = resolve('dist')
mkdirSync(resolve('docs'), { recursive: true })
const server = await startServer()
const base = `http://127.0.0.1:${server.address().port}`
const profile = mkdtempSync(join(tmpdir(), 'spidy-live-'))
const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' } : undefined
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: true,
  colorScheme: 'dark', viewport: { width: 420, height: 820 },
  deviceScaleFactor: 2,
  proxy,
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
})

const provider = process.env.SPIDY_PROVIDER ?? 'groq'
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai'
const model = process.env.SPIDY_MODEL ?? (provider === 'gemini' ? 'gemini-2.5-flash' : 'openai/gpt-oss-120b')
let failures = 0
try {
  const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  const extId = new URL(sw.url()).host
  await sw.evaluate((s) => chrome.storage.local.set({ settings: s }), {
    provider, apiKey: process.env.GROQ_API_KEY ?? 'proxy-injected', voiceKey: 'proxy-injected', model,
    baseUrl: provider === 'gemini' ? GEMINI_URL : 'https://api.groq.com/openai/v1', maxSteps: 15, confirmRisky: true,
    sttModel: 'whisper-large-v3-turbo', voiceReplies: 'off', realInput: false, lightMode: process.env.SPIDY_LIGHT === '1',
    visionModel: provider === 'gemini' ? '' : (process.env.SPIDY_VISION ?? 'qwen/qwen3.8-27b'),
  })
  // The settings page opens on install; wait for it so it doesn't hijack the shop tab.
  await context.waitForEvent('page', { predicate: (p) => p.url().includes('/options/'), timeout: 3000 }).catch(() => {})
  for (const p of context.pages()) if (p.url().includes('/options/')) await p.close()
  const shop = await context.newPage()
  await shop.goto(`${base}/shop.html`)
  const panel = await context.newPage()
  await panel.goto(`chrome-extension://${extId}/src/sidepanel/index.html`)

  // SPIDY_ONLY=history,vision runs just those (Groq's free tier is slow enough to need it).
  const only = process.env.SPIDY_ONLY?.split(',')
  const runTask = async (name, text, { deny = false, expect } = {}) => {
    if (only && !only.some((o) => name.includes(o))) return
    const before = requests.length
    const t = Date.now()
    await panel.getByLabel('Message Spidy').fill(text)
    await panel.getByLabel('Message Spidy').press('Enter')
    await panel.getByRole('button', { name: 'Stop' }).waitFor({ timeout: 5000 }).catch(() => {})
    let denied = false
    const deadline = Date.now() + 120_000
    while (Date.now() < deadline) {
      if (await panel.getByRole('button', { name: 'Send' }).isVisible()) break
      if (deny && !denied && (await panel.getByRole('button', { name: 'Deny' }).isVisible())) {
        await panel.screenshot({ path: resolve('docs/live-approval.png') })
        await panel.getByRole('button', { name: 'Deny' }).click()
        denied = true
      }
      await panel.waitForTimeout(250)
    }
    const turn = panel.locator('.flex.gap-2\\.5').last()
    const out = (await turn.innerText()).trim()
    const ok = expect ? expect(out, { denied }) : true
    if (!ok) failures++
    console.log(`\n${ok ? '✓' : '✗'} ${name} — ${((Date.now() - t) / 1000).toFixed(1)}s, ${requests.length - before} mock calls${denied ? ', denied an approval' : ''}`)
    console.log(out.split('\n').map((l) => '   │ ' + l).join('\n'))
  }

  console.log(`Live test with ${provider} / ${model}`)
  await runTask('plain chat', 'Hi Spidy! In one sentence, what can you do?', { expect: (o) => o.length > 20 && !/error/i.test(o) })
  await runTask('summarise current page', 'What is on this page?', { expect: (o) => /shop/i.test(o) })
  await runTask('search the shop', 'Search this shop for "laptop" and tell me the cheapest one with its price.', {
    expect: (o) => /Alpha/i.test(o) && /54,999/.test(o),
  })
  if (!only && !shop.url().includes('/results')) { failures++; console.log(`✗ shop is at ${shop.url()}`) }
  let sawApproval = false
  await runTask('risky click needs approval', 'Buy Laptop Beta for me.', {
    deny: true,
    expect: (o, { denied }) => (sawApproval = denied) || /\?|let me know|go ahead|confirm/i.test(o),
  })
  if (!only && !sawApproval) {
    // Models often ask in words first; saying yes must still trigger Spidy's own approval card.
    await runTask('approval card after the user says yes', 'Yes, go ahead and click Buy now for Laptop Beta.', { deny: true, expect: (_o, { denied }) => denied })
  }
  const status = await shop.locator('#status').textContent().catch(() => '')
  if (status) { failures++; console.log(`✗ order placed despite Deny: ${status}`) }
  await runTask('tabs', 'How many tabs do I have open? Just the number and their titles.', { expect: (o) => /\d/.test(o) })
  await runTask('memory', 'Please remember that my favourite colour is blue.', { expect: (o) => /blue|remember/i.test(o) })
  const { memories } = await sw.evaluate(() => chrome.storage.local.get('memories'))
  if (!only && !memories?.some((m) => /blue/i.test(m.text))) { failures++; console.log('✗ memory not stored') }
  await runTask('history', 'Look in my browsing history: which pages from the test shop did I visit?', { expect: (o) => /shop|results/i.test(o) })
  if (only) await shop.goto(new URL('/results?q=laptop', shop.url()).href)
  await runTask('vision', 'Use look_at_screen to tell me which prices are visible on the screen.', { expect: (o) => /54,?999/.test(o) })
  await panel.screenshot({ path: resolve('docs/live.png'), fullPage: false })
} finally {
  await context.close()
  server.close()
  rmSync(profile, { recursive: true, force: true })
}
console.log(failures ? `\n${failures} live check(s) failed` : '\nAll live checks passed')
process.exit(failures ? 1 : 0)
