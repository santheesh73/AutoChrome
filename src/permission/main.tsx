import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../styles.css'
import { Logo } from '../shared/Logo'
import { initTheme } from '../shared/theme'

function MicPermission() {
  const [state, setState] = useState<'idle' | 'granted' | 'denied'>('idle')
  const ask = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.getTracks().forEach((t) => t.stop())
      setState('granted')
      setTimeout(() => window.close(), 1800)
    } catch {
      setState('denied')
    }
  }
  return (
    <div className="grid min-h-full place-items-center p-6">
      <div className="max-w-sm rounded-2xl border border-ink-800 bg-ink-900 p-6 text-center">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-spidy-500/12 text-spidy-500 ring-1 ring-spidy-500/20">
          <Logo size={34} />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-white">Let Spidy hear you</h1>
        <p className="mt-1.5 text-[13px] text-ink-400">
          Chrome needs your OK once before Spidy can use the microphone. Audio is only recorded while the mic button is on, and is sent to Groq to be transcribed.
        </p>
        {state === 'granted' ? (
          <p className="mt-5 text-[14px] font-medium text-emerald-400">Microphone allowed. You can go back to Spidy.</p>
        ) : (
          <button onClick={ask} className="mt-5 rounded-lg bg-spidy-500 px-5 py-2 text-[14px] font-semibold text-onaccent hover:bg-spidy-600">
            Allow microphone
          </button>
        )}
        {state === 'denied' && (
          <p className="mt-3 text-[12.5px] text-red-300">
            Access was blocked. Click the icon at the left of the address bar, set Microphone to Allow, then try again.
          </p>
        )}
      </div>
    </div>
  )
}

initTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MicPermission />
  </StrictMode>,
)
