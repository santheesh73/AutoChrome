import { afterEach, expect, it, vi } from 'vitest'
import { isBusy, runAgent, stopRun } from '../../src/background/agent'
import { canResume, ProgressGuard, relevantMemories } from '../../src/background/tasks'
import { runRoutineUnattended } from '../../src/background/routines'
import { DEFAULT_SETTINGS } from '../../src/shared/types'
import { getSettings } from '../../src/shared/settings'

vi.mock('../../src/shared/settings', () => ({ getSettings: vi.fn() }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('reserves the window during initialization and releases it after setup errors', async () => {
  vi.stubGlobal('chrome', { storage: { session: { remove: vi.fn().mockResolvedValue(undefined) } } })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(getSettings).mockRejectedValueOnce(new Error('storage unavailable'))
  const emit = vi.fn()
  const first = runAgent({ windowId: 42, text: 'test', emit })
  expect(isBusy(42)).toBe(true)
  const second = vi.fn()
  await runAgent({ windowId: 42, text: 'overlap', emit: second })
  expect(second).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }))
  await first
  expect(isBusy(42)).toBe(false)
  expect(emit).toHaveBeenLastCalledWith({ type: 'turn_end', completed: false })
})

it('ignores disconnects from other panels', async () => {
  vi.mocked(getSettings).mockResolvedValueOnce(DEFAULT_SETTINGS)
  const emit = vi.fn()
  const run = runAgent({ windowId: 8, text: 'test', emit, unattended: true })
  stopRun(8, vi.fn())
  await run
  expect(emit).toHaveBeenCalledWith(expect.objectContaining({ action: 'open_settings' }))
})

it('requires unchanged output and tab for repeat detection', () => {
  const guard = new ProgressGuard()
  const call = { id: 'a', type: 'function' as const, function: { name: 'read_page', arguments: '{}' } }
  expect(guard.observe(call, 1, 'first')).toBe(false)
  expect(guard.observe(call, 1, 'second')).toBe(false)
  expect(guard.observe(call, 2, 'second')).toBe(false)
  expect(guard.observe(call, 2, 'second')).toBe(true)
})

it('defaults unknown tools and mutations to unsafe for replay', () => {
  expect(canResume('read_page')).toBe(true)
  for (const name of ['click', 'type_text', 'remember', 'unknown']) expect(canResume(name)).toBe(false)
})

it('ranks matching facts above recent ones and excludes expired facts', () => {
  const items = ['prefers Chennai', 'likes tea', 'Chennai weather'].map((text, i) => ({
    text, id: String(i), createdAt: i, expiresAt: i === 2 ? 1 : undefined,
  }))
  expect(relevantMemories(items, 'Chennai weather', 1)).toEqual([items[0]])
})

it('reschedules a busy scheduled run without changing its recurring alarm', async () => {
  const create = vi.fn()
  vi.stubGlobal('chrome', {
    windows: { getLastFocused: async () => ({ id: 41 }) },
    alarms: { create },
  })
  let finish!: (settings: typeof DEFAULT_SETTINGS) => void
  vi.mocked(getSettings).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const active = runAgent({ windowId: 41, text: 'busy', emit: vi.fn() })
  try {
    await runRoutineUnattended({
      id: 'daily', name: 'Morning', prompt: 'list tabs', enabled: true,
      schedule: { kind: 'daily', time: '09:00' },
    }, true)
    expect(create).toHaveBeenCalledWith('retry-routine:daily', { delayInMinutes: 1 })
  } finally {
    finish(DEFAULT_SETTINGS)
    await active
  }
})
