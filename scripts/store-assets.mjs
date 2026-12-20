// Builds Chrome Web Store screenshots (1280x800) and the small promo tile (440x280) from docs/*.png.
import { readFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadPlaywright } from './pw.mjs'

const { chromium } = await loadPlaywright()
const out = resolve('store/screenshots')
mkdirSync(out, { recursive: true })
const img = (f) => `data:image/png;base64,${readFileSync(resolve(f)).toString('base64')}`
const icon = img('public/icons/icon128.png')

const shots = [
  ['1-chat', 'docs/search.png', 'Ask in plain words', 'Spidy reads the page, searches, clicks and types for you, right in Chrome\u2019s side panel.'],
  ['2-approval', 'docs/approval.png', 'You stay in control', 'Spidy asks before it buys, sends, posts or deletes anything. Deny, and nothing happens.'],
  ['3-voice', 'docs/voice.png', 'Just say it', 'Talk to Spidy with the mic or say \u201cHey Spidy\u201d. It answers out loud.'],
  ['4-security', 'docs/security.png', 'Private and safe by design', 'Blocked sites, redacted card numbers, prompt-injection warnings and an activity log.'],
  ['5-providers', 'docs/home.png', 'Your model, your key', 'Use Groq, Gemini, a local Ollama model or any compatible API. Light mode saves tokens.'],
]
const page = (body, w, h) => `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}body{width:${w}px;height:${h}px;overflow:hidden;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#fff;
background:radial-gradient(900px 600px at 15% 10%,#3b0a18 0%,#0b0d12 60%)}</style>${body}`

const browser = await chromium.launch()
for (const [name, file, title, text] of shots) {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await p.setContent(page(`
  <div style="display:flex;height:800px;align-items:center;padding:0 90px;gap:70px">
    <div style="flex:1">
      <img src="${icon}" width="72" height="72" style="border-radius:16px">
      <h1 style="font-size:54px;line-height:1.1;margin-top:28px;font-weight:700">${title}</h1>
      <p style="font-size:24px;line-height:1.45;margin-top:22px;color:#cbd2e0;max-width:520px">${text}</p>
    </div>
    <div style="height:720px;border-radius:22px;overflow:hidden;box-shadow:0 30px 80px #000a;border:1px solid #ffffff22">
      <img src="${img(file)}" style="height:720px;display:block;${file.includes('security') ? 'object-fit:cover;width:436px;object-position:top' : ''}">
    </div>
  </div>`, 1280, 800))
  await p.screenshot({ path: `${out}/${name}.png` })
  await p.close()
}
const t = await browser.newPage({ viewport: { width: 440, height: 280 } })
await t.setContent(page(`<div style="height:280px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center">
  <img src="${icon}" width="84" height="84" style="border-radius:18px"><h1 style="font-size:46px;margin-top:14px">Spidy</h1>
  <p style="font-size:17px;color:#cbd2e0;margin-top:6px">Your AI agent inside Chrome</p></div>`, 440, 280))
await t.screenshot({ path: `${out}/promo-small-440x280.png` })
await browser.close()
console.log('store assets written to', out)
