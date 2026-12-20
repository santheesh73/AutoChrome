const RISKY_WORDS =
  /\b(buy|purchase|pay|payment|checkout|check out|place order|order now|send|post|publish|tweet|reply all|delete|remove|discard|unsubscribe|subscribe|transfer|withdraw|submit|book now|reserve|donate|sign out|log out|logout|deactivate|cancel (?:subscription|order|account))\b/i

/** Returns the risky word if a button/link label looks like an irreversible action. */
export function riskyLabel(label: string | undefined): string | null {
  if (!label) return null
  const m = label.match(RISKY_WORDS)
  return m ? m[0] : null
}
