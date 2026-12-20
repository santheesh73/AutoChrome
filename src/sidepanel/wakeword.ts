/** "Hey Spidy" wake-word detection using Chrome's built-in speech recognition. */

const WAKE = /\b(?:hey|hay|hi|ok|okay|yo)[\s,.!-]+(?:spi+d(?:y|ey|ee|ie|i)|spy[\s-]?d(?:y|ey|ee|ie|i))\b[\s,.!?:-]*/i

/** Finds the wake phrase in a transcript and returns whatever was said after it. */
export function matchWake(transcript: string): { matched: boolean; rest: string } {
  const m = transcript.match(WAKE)
  if (!m || m.index == null) return { matched: false, rest: '' }
  return { matched: true, rest: transcript.slice(m.index + m[0].length).trim() }
}

interface RecognitionResult {
  isFinal: boolean
  0: { transcript: string }
}
interface RecognitionEvent {
  resultIndex: number
  results: ArrayLike<RecognitionResult>
}
interface Recognition {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((e: RecognitionEvent) => void) | null
  onend: (() => void) | null
  onerror: ((e: { error: string }) => void) | null
  start(): void
  stop(): void
  abort(): void
}

export type WakeError = 'unsupported' | 'permission' | 'network'

export function wakeSupported(): boolean {
  const w = window as unknown as Record<string, unknown>
  return !!(w.SpeechRecognition ?? w.webkitSpeechRecognition)
}

export class WakeListener {
  private rec?: Recognition
  private stopped = false
  private fired = false
  private retry?: ReturnType<typeof setTimeout>
  private networkErrors = 0

  constructor(
    private cb: {
      /** `rest` is what was said after the wake phrase ('' if nothing yet). */
      onWake: (rest: string) => void
      onError: (kind: WakeError) => void
      onActive?: (active: boolean) => void
    },
  ) {}

  start(): void {
    const w = window as unknown as Record<string, new () => Recognition>
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition
    if (!Ctor) return this.cb.onError('unsupported')
    this.stopped = false
    this.begin(Ctor)
  }

  private begin(Ctor: new () => Recognition): void {
    if (this.stopped) return
    const rec = new Ctor()
    this.rec = rec
    this.fired = false
    rec.continuous = true
    rec.interimResults = true
    rec.lang = navigator.language || 'en-US'
    rec.onresult = (e) => {
      if (this.fired || this.stopped) return
      // Ignore Spidy's own voice.
      if ('speechSynthesis' in window && speechSynthesis.speaking) return
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        const { matched, rest } = matchWake(r[0].transcript)
        if (!matched) continue
        // Fire at once for a bare "Hey Spidy"; wait for the sentence to finish if a command follows.
        if (rest === '' || r.isFinal) {
          this.fired = true
          this.networkErrors = 0
          this.stop()
          this.cb.onWake(rest)
          return
        }
      }
    }
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.stopped = true
        this.cb.onError('permission')
      } else if (e.error === 'network') {
        if (++this.networkErrors >= 3) {
          this.stopped = true
          this.cb.onError('network')
        }
      }
      // 'no-speech' and 'aborted' are normal; recognition simply restarts below.
    }
    rec.onend = () => {
      this.cb.onActive?.(false)
      // Chrome ends continuous recognition after silence, so quietly start it again.
      if (!this.stopped) this.retry = setTimeout(() => this.begin(Ctor), 350)
    }
    try {
      rec.start()
      this.cb.onActive?.(true)
    } catch {
      this.retry = setTimeout(() => this.begin(Ctor), 1000)
    }
  }

  stop(): void {
    this.stopped = true
    clearTimeout(this.retry)
    const rec = this.rec
    if (rec) {
      rec.onresult = rec.onend = rec.onerror = null
      try {
        rec.abort()
      } catch {
        /* already stopped */
      }
    }
    this.cb.onActive?.(false)
  }
}

/** A short two-note chime so you know Spidy heard its name. */
export function chime(): void {
  try {
    const ctx = new AudioContext()
    const t = ctx.currentTime
    for (const [i, freq] of [660, 880].entries()) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, t + i * 0.1)
      gain.gain.exponentialRampToValueAtTime(0.15, t + i * 0.1 + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.1 + 0.16)
      osc.connect(gain).connect(ctx.destination)
      osc.start(t + i * 0.1)
      osc.stop(t + i * 0.1 + 0.18)
    }
    setTimeout(() => void ctx.close(), 600)
  } catch {
    /* no audio output */
  }
}
