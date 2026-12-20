const cfg = window.SPIDY_CONFIG
const ua = navigator.userAgent
const isFirefox = /Firefox\//.test(ua)
const isSafari = /Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\/|OPR\//.test(ua)
const unsupported = isFirefox || isSafari || /Mobi|Android|iPhone|iPad/.test(ua)
const dialog = document.getElementById('install-dialog')
const buttons = document.querySelectorAll('[data-install]')

function label(text) { document.querySelectorAll('[data-install-label]').forEach((n) => (n.textContent = text)) }

if (unsupported) {
  const what = /Mobi|Android|iPhone|iPad/.test(ua) ? 'Open on a desktop to install' : isFirefox ? 'Not available for Firefox yet' : 'Not available for Safari yet'
  label(what)
  buttons.forEach((b) => b.classList.add('btn-disabled'))
  document.getElementById('install-note').textContent = 'Spidy runs in Chrome, Edge, Brave and Vivaldi on a computer.'
} else if (cfg.STORE_URL) {
  buttons.forEach((b) => { b.href = cfg.STORE_URL; b.target = '_blank'; b.rel = 'noopener' })
} else {
  label('Add to Chrome — free')
}

buttons.forEach((b) =>
  b.addEventListener('click', (e) => {
    if (unsupported) return e.preventDefault()
    if (cfg.STORE_URL) return
    e.preventDefault()
    const a = Object.assign(document.createElement('a'), { href: cfg.ZIP_URL, download: 'spidy-extension.zip' })
    document.body.append(a); a.click(); a.remove()
    dialog.showModal()
  }),
)

document.querySelectorAll('[data-copy]').forEach((b) =>
  b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.querySelector('span').textContent = 'Copied' } catch { b.querySelector('span').textContent = 'Select and copy' }
    setTimeout(() => (b.querySelector('span').textContent = 'Copy'), 1800)
  }),
)
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close() })
