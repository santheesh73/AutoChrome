// Renders public/icons/icon{16,32,48,128}.png from the Spidy mark.
import { loadPlaywright } from './pw.mjs'
import { mkdirSync } from 'node:fs'
const { chromium } = await loadPlaywright()

const svg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#11141b"/>
  <g transform="translate(6 5) scale(0.82)" fill="none" color="#f43f5e">
    <path d="M32 2v16" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" opacity="0.6"/>
    <g stroke="currentColor" stroke-width="${size < 32 ? 4.6 : 3.6}" stroke-linecap="round" stroke-linejoin="round">
      <path d="M25 31 15 22 9 27"/><path d="M24 36 12 33 5 39"/><path d="M24 41 12 44 7 52"/><path d="M26 46 18 53 15 61"/>
      <path d="M39 31 49 22 55 27"/><path d="M40 36 52 33 59 39"/><path d="M40 41 52 44 57 52"/><path d="M38 46 46 53 49 61"/>
    </g>
    <circle cx="32" cy="24" r="6.5" fill="currentColor"/><ellipse cx="32" cy="40" rx="9.5" ry="11.5" fill="currentColor"/>
    <circle cx="29.6" cy="23" r="1.6" fill="#11141b"/><circle cx="34.4" cy="23" r="1.6" fill="#11141b"/>
  </g>
</svg>`

mkdirSync('public/icons', { recursive: true })
const browser = await chromium.launch()
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${svg(size)}`)
  await page.locator('svg').screenshot({ path: `public/icons/icon${size}.png`, omitBackground: true })
  await page.close()
}
await browser.close()
console.log('icons written')
