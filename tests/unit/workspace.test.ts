import { afterEach, expect, it, vi } from 'vitest'
import { csv, reportRows } from '../../src/sidepanel/export'
import { transcribe } from '../../src/sidepanel/voice'
import { chooseModel, costFor } from '../../src/shared/usage'
import { DEFAULT_SETTINGS } from '../../src/shared/types'

afterEach(() => vi.unstubAllGlobals())

it('exports the latest table and protects CSV formula cells', () => {
  const rows = reportRows([{ id: '1', role: 'assistant', parts: [{
    kind: 'text', text: '| Item | Price |\n| --- | --- |\n| Tea | 5 |',
  }] }])
  expect(rows).toEqual([['Item', 'Price'], ['Tea', '5']])
  expect(csv([['=1+1', 'a"b']])).toContain(`"'=1+1","a""b"`)
})

it('uses the research model only for complex tasks and leaves unknown rates unpriced', () => {
  const settings = { ...DEFAULT_SETTINGS, reasoningModel: 'large', rates: { 'groq/large': { input: 1, output: 3 } } }
  expect(chooseModel(settings, false)).toBe(settings.model)
  expect(chooseModel(settings, true)).toBe('large')
  expect(costFor(settings, 10, 10)).toBeUndefined()
  expect(costFor({ ...settings, model: 'large' }, 1000, 1000)).toBeCloseTo(0.004, 6)
})

it('keeps local transcription on loopback without forwarding API keys or following redirects', async () => {
  const request = vi.fn().mockResolvedValue(Response.json({ text: 'local reply' }))
  vi.stubGlobal('fetch', request)
  const settings = { ...DEFAULT_SETTINGS, localVoice: true, apiKey: 'example' }
  await expect(transcribe(new Blob(), { ...settings, localVoiceUrl: 'https://example.org/v1' })).rejects.toThrow()
  expect(request).not.toHaveBeenCalled()
  expect(await transcribe(new Blob(), settings)).toBe('local reply')
  expect(request).toHaveBeenCalledWith('http://127.0.0.1:8000/v1/audio/transcriptions', expect.objectContaining({ headers: {}, redirect: 'error' }))
})
