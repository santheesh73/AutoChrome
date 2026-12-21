import { describe, expect, it } from 'vitest'
import { resolveTheme } from '../../src/shared/theme'
import { DEFAULT_SETTINGS } from '../../src/shared/types'
import { withDefaults } from '../../src/shared/settings'

describe('theme', () => {
  it('follows the system only when set to System', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme(undefined, false)).toBe('light')
  })
  it('defaults to System, including for settings saved before themes existed', () => {
    expect(DEFAULT_SETTINGS.theme).toBe('system')
    expect(withDefaults({ model: 'x' }).theme).toBe('system')
  })
})
