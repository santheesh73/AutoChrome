import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Headless Chrome cannot accept optional permission prompts. Simulate a user
// who granted the test websites, history and bookmarks in this temporary copy.
export function withTestGrants(profile, build) {
  const directory = join(profile, 'extension')
  cpSync(build, directory, { recursive: true })
  const path = join(directory, 'manifest.json')
  const manifest = JSON.parse(readFileSync(path, 'utf8'))
  manifest.permissions.push('history', 'bookmarks')
  manifest.optional_permissions = manifest.optional_permissions.filter(p => !['history', 'bookmarks'].includes(p))
  manifest.host_permissions = manifest.optional_host_permissions
  delete manifest.optional_host_permissions
  writeFileSync(path, JSON.stringify(manifest))
  return directory
}
