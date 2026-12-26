import { apiBase } from '../background/groq'
import { speechConfig } from '../shared/providers'
import type { Settings } from '../shared/types'

/** Records from the microphone and stops by itself after a pause in speech. */
export class Recorder {
  private stream?: MediaStream
  private rec?: MediaRecorder
  private chunks: Blob[] = []
  private audio?: AudioContext
  private raf = 0
  private done?: (blob: Blob) => void

  async start(opts: { onLevel: (level: number) => void; onAutoStop: () => void }): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : ''
    this.rec = new MediaRecorder(this.stream, mime ? { mimeType: mime } : undefined)
    this.chunks = []
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data)
    this.rec.onstop = () => this.done?.(new Blob(this.chunks, { type: this.rec?.mimeType || 'audio/webm' }))
    this.rec.start(250)

    // Simple voice-activity detection: stop after ~1.6s of quiet once speech was heard.
    this.audio = new AudioContext()
    const analyser = this.audio.createAnalyser()
    analyser.fftSize = 1024
    this.audio.createMediaStreamSource(this.stream).connect(analyser)
    const buf = new Float32Array(analyser.fftSize)
    const started = performance.now()
    let heard = false
    let quietSince = 0
    const tick = () => {
      analyser.getFloatTimeDomainData(buf)
      let sum = 0
      for (const v of buf) sum += v * v
      const rms = Math.sqrt(sum / buf.length)
      opts.onLevel(Math.min(1, rms * 8))
      const now = performance.now()
      if (rms > 0.02) {
        heard = true
        quietSince = 0
      } else if (heard) {
        quietSince ||= now
        if (now - quietSince > 1600) return opts.onAutoStop()
      }
      if (now - started > 45_000) return opts.onAutoStop()
      this.raf = requestAnimationFrame(tick)
    }
    this.raf = requestAnimationFrame(tick)
  }

  stop(): Promise<Blob> {
    return new Promise((resolve) => {
      this.done = resolve
      if (this.rec?.state === 'recording') this.rec.stop()
      else resolve(new Blob(this.chunks))
      this.cleanup()
    })
  }

  cancel(): void {
    this.done = undefined
    if (this.rec?.state === 'recording') this.rec.stop()
    this.cleanup()
  }

  private cleanup(): void {
    cancelAnimationFrame(this.raf)
    this.stream?.getTracks().forEach((t) => t.stop())
    void this.audio?.close().catch(() => {})
  }
}

export class MicPermissionError extends Error {}

/** The side panel can't show Chrome's mic prompt, so the first time we open a small page that can. */
export async function startRecording(rec: Recorder, opts: Parameters<Recorder['start']>[0]): Promise<void> {
  try {
    await rec.start(opts)
  } catch (e) {
    if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) {
      await chrome.tabs.create({ url: chrome.runtime.getURL('src/permission/index.html') })
      throw new MicPermissionError('Allow microphone access in the tab that just opened, then tap the mic again.')
    }
    if (e instanceof DOMException && e.name === 'NotFoundError') throw new Error('No microphone found.')
    throw e
  }
}

/** Speech-to-text with Whisper (Groq, or the custom provider's own endpoint). */
export async function transcribe(blob: Blob, settings: Settings): Promise<string> {
  const local = settings.localVoice
  const cfg = local ? { baseUrl: settings.localVoiceUrl || 'http://127.0.0.1:8000/v1', key: '' } : speechConfig(settings)
  if (local && cfg) {
    const url = new URL(cfg.baseUrl)
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.username || url.password || url.search || url.hash)
      throw new Error('Choose a local transcription endpoint on localhost or 127.0.0.1.')
  }
  if (!cfg) throw new Error('Voice needs a Groq key (it does the speech-to-text). Add it in Settings → Voice.')
  const form = new FormData()
  form.append('file', blob, 'speech.webm')
  form.append('model', local ? settings.localVoiceModel || 'whisper-1' : settings.sttModel)
  form.append('response_format', 'json')
  form.append('temperature', '0')
  const res = await fetch(`${apiBase({ baseUrl: cfg.baseUrl })}/audio/transcriptions`, {
    method: 'POST',
    headers: cfg.key ? { Authorization: 'Bearer ' + cfg.key } : {},
    redirect: 'error',
    body: form,
  })
  const body = (await res.json().catch(() => null)) as { text?: string; error?: { message?: string } } | null
  if (!res.ok) throw new Error(body?.error?.message ?? `Transcription failed (HTTP ${res.status})`)
  const text = (body?.text ?? '').trim()
  // Whisper returns punctuation or a stray word for silence.
  return /^[\s.,!?…-]*$/.test(text) ? '' : text
}

export function speak(text: string, local = false): void {
  if (!text.trim() || !('speechSynthesis' in window)) return
  speechSynthesis.cancel()
  const voice = local ? speechSynthesis.getVoices().find(v => v.localService && v.lang.startsWith(navigator.language.split('-')[0])) : undefined
  if (local && !voice) return
  // Long replies are split so Chrome doesn't cut speech off midway.
  const chunks = text.match(/[^.!?\n]+[.!?\n]*/g)?.map((s) => s.trim()).filter(Boolean) ?? [text]
  for (const chunk of chunks.slice(0, 40)) {
    const u = new SpeechSynthesisUtterance(chunk)
    if (voice) u.voice = voice
    u.rate = 1.05
    speechSynthesis.speak(u)
  }
}

export function stopSpeaking(): void {
  if ('speechSynthesis' in window) speechSynthesis.cancel()
}
