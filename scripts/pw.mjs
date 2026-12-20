// Loads Playwright from the project, or from PLAYWRIGHT_MODULE (a path to a global install).
import { createRequire } from 'node:module'

export async function loadPlaywright() {
  try {
    return await import('playwright')
  } catch {
    const path = process.env.PLAYWRIGHT_MODULE
    if (!path) throw new Error('Playwright not found. Run `pnpm add -D playwright` or set PLAYWRIGHT_MODULE.')
    return createRequire(import.meta.url)(path)
  }
}
