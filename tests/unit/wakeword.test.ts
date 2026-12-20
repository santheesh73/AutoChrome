import { describe, expect, it } from 'vitest'
import { matchWake } from '../../src/sidepanel/wakeword'

describe('matchWake', () => {
  it.each(['hey spidy', 'Hey Spidy!', 'hey spidey', 'Hey, Spidy.', 'hay spidi', 'okay spidy', 'ok spidee', 'hi spidy', 'hey spy dee'])('hears "%s"', (t) => {
    const r = matchWake(t)
    expect(r.matched).toBe(true)
    expect(r.rest).toBe('')
  })

  it('returns the command that follows', () => {
    expect(matchWake('Hey Spidy, what tabs do I have open?')).toEqual({ matched: true, rest: 'what tabs do I have open?' })
    expect(matchWake("well hey spidy summarise this page")).toEqual({ matched: true, rest: 'summarise this page' })
  })

  it.each(['hello there', 'spidy is a spider', 'they spidy', 'hey spider', 'hey speedy', 'I said hey to Sam'])('ignores "%s"', (t) => {
    expect(matchWake(t).matched).toBe(false)
  })
})
