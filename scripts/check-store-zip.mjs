// Sanity-checks the Web Store zip: manifest fields, icons, size, no test-only permissions, no remote code.
import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'

const zip = 'spidy-webstore.zip'
const read = (f) => execFileSync('unzip', ['-p', zip, f], { encoding: 'utf8', maxBuffer: 64e6 })
const list = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).split('\n').filter(Boolean)
const m = JSON.parse(read('manifest.json'))
const problems = []
if (m.manifest_version !== 3) problems.push('not manifest v3')
if (!m.name || m.name.length > 45) problems.push('name missing or > 45 chars')
if ((m.description ?? '').length > 132) problems.push('description > 132 chars')
for (const s of ['16', '48', '128']) if (!m.icons?.[s] || !list.includes(m.icons[s])) problems.push(`icon ${s} missing`)
if (m.permissions?.includes('debugger')) problems.push('debugger must be optional, not required')
if (!m.optional_permissions?.includes('debugger')) problems.push('optional debugger permission missing')
if (list.some((f) => f.endsWith('.map'))) problems.push('source maps in zip')
const bad = list.filter((f) => /\.(js|html)$/.test(f)).filter((f) => /<script[^>]+src=["']https?:|eval\(|new Function\(/.test(read(f)))
if (bad.length) problems.push(`possible remote/eval code in: ${bad.join(', ')}`)
const kb = Math.round(statSync(zip).size / 1024)
if (problems.length) { console.error('Store zip problems:\n- ' + problems.join('\n- ')); process.exit(1) }
console.log(`${zip}: ${kb} KB, ${list.length} files, v${m.version} — OK`)
