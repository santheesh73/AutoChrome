import { describe, expect, it } from 'vitest'
import { ALL_TOOLS, toToolDefs } from '../../src/background/tools'

describe('tool definitions', () => {
  const defs = toToolDefs(ALL_TOOLS)
  it('are valid function schemas with unique names', () => {
    const names = defs.map((d) => d.function.name)
    expect(new Set(names).size).toBe(names.length)
    for (const d of defs) {
      expect(d.function.description.length).toBeGreaterThan(10)
      expect(d.function.parameters).toMatchObject({ type: 'object' })
      expect(d.function.parameters).not.toHaveProperty('$schema')
    }
  })
  it('stay small enough for low token-per-minute limits', () => {
    // ~4 chars per token; Groq's free tier allows 8000 tokens/min on some models.
    expect(JSON.stringify(defs).length).toBeLessThan(9000)
  })
})
