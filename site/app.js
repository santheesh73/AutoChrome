// The defaults keep the button working if config.js did not load.
const cfg = { STORE_URL: '', ZIP_URL: 'download/spidy-extension.zip', ...window.SPIDY_CONFIG }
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

// ---- Motion: scroll reveal and nav shadow ----
document.documentElement.classList.add('js')
const reveal = document.querySelectorAll('.section h2, .steps, .steps li, .grid article, .split > *, .narrow details, .final > *')
const seen = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target) }
}, { threshold: 0.15 })
reveal.forEach((n) => {
  const i = [...n.parentElement.children].indexOf(n)
  n.style.setProperty('--i', String(Math.min(i, 6)))
  if (!n.classList.contains('steps')) n.classList.add('reveal')
  // Once shown, drop the reveal styles so hover effects work without the entrance delay.
  n.addEventListener('transitionend', (e) => { if (e.target === n && e.propertyName === 'transform' && n.classList.contains('in')) n.classList.remove('reveal') })
  seen.observe(n)
})
const nav = document.querySelector('.nav')
const onScroll = () => nav.classList.toggle('scrolled', scrollY > 10)
addEventListener('scroll', onScroll, { passive: true })
onScroll()
