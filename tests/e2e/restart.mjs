import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { loadPlaywright } from '../../scripts/pw.mjs'
import { requests, startServer } from './mock-server.mjs'

const { chromium } = await loadPlaywright()
const dist = resolve('dist')
const profile = mkdtempSync(join(tmpdir(), 'spidy-restart-'))
const server = await startServer()
const base = 'http://127.0.0.1:' + server.address().port
let context
let panelUrl
let phase = 'first launch'
async function launch() {
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true,
    args: ['--disable-extensions-except=' + dist, '--load-extension=' + dist],
  })
  context.setDefaultTimeout(12000)
  // A restored profile may start the extension worker lazily.
  if (!panelUrl) {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
    panelUrl = new URL('src/sidepanel/index.html', worker.url()).href
  }
  const page = await context.newPage()
  await page.goto(base + '/shop.html')
  const panel = await context.newPage()
  await panel.goto(panelUrl)
  await panel.getByRole('button', { name: 'Library', exact: true }).waitFor()
  return panel
}

try {
  const panel = await launch()
  phase = 'initial permissions'
  const grants = await panel.evaluate(() => chrome.permissions.getAll())
  assert.ok(!grants.permissions.includes('history') && !grants.permissions.includes('bookmarks'))
  assert.deepEqual((grants.origins ?? []).filter(origin => /^(https?:|\*:|<all_urls>)/.test(origin)), [])
  phase = 'pause first run'
  await panel.evaluate(baseUrl => chrome.storage.local.set({ settings: {
    baseUrl, provider: 'custom', apiKey: 'test-key', model: 'main', reasoningModel: 'mock-small', persistTasks: true,
  } }), base + '/v1')
  await panel.getByLabel('Message Spidy').fill('Research checkpoint')
  await panel.getByLabel('Message Spidy').press('Enter')
  await panel.getByText('Check open tabs', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Pause', exact: true }).click()
  await panel.getByRole('button', { name: 'Resume', exact: true }).waitFor()
  assert.equal(requests[0].model, 'mock-small')
  phase = 'close first browser'
  await context.close()
  phase = 'reopen profile'
  const reopened = await launch()
  phase = 'recover from disk'
  await reopened.getByRole('button', { name: 'Library', exact: true }).click()
  await reopened.getByRole('button', { name: 'Recover', exact: true }).click()
  await reopened.getByText('Checkpoint finished.').waitFor()
  await reopened.getByRole('button', { name: 'Send', exact: true }).waitFor()
  const keys = await reopened.evaluate(async () => Object.keys(await chrome.storage.local.get(null)))
  assert.ok(!keys.some(key => key.startsWith('recovery:')))
  console.log('Fresh permissions, model routing and recovery across Chromium restarts passed')
} catch (error) {
  const message = (phase + ' — ' + error.message).replaceAll('%', '%25').replaceAll('\n', '%0A').replaceAll('\r', '%0D')
  console.error('::error::' + message)
  throw error
} finally {
  await context?.close()
  server.close()
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
