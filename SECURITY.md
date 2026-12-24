# Spidy security and privacy

Spidy can read and act on any website you open, so it is built to assume that **web pages are hostile** and that **the AI can be tricked**. This file lists the protections, where the data goes, and what is *not* covered.

## Where your data goes
| Data | Goes to | Notes |
|---|---|---|
| Your messages, page text and element lists | The provider you pick in Settings (Groq, Gemini, Ollama or a custom address) | Over https only (plain http is allowed only for `localhost`, for local models). Card numbers, ID numbers and API secrets are removed from page text first. |
| Voice recordings | Groq Whisper (needs a Groq key even if chat uses Gemini or Ollama) | Only while the mic is on. |
| Wake word audio | Google, through Chrome's built-in speech recognition | Only while "Hey Spidy" is turned on and the panel is open. |
| API key, settings, memories, routines, activity log | `chrome.storage.local` in your browser only | Not readable by web pages (`TRUSTED_CONTEXTS`). Use Settings → "Delete everything" to wipe it. |
| Chat history | `chrome.storage.session` | Kept in memory; gone when Chrome closes. |

Spidy has no server and no analytics.

## Protections
**Against web pages hijacking the AI (prompt injection)**
- Page content is labelled untrusted; the system prompt tells the model never to follow it.
- Text that looks like instructions to an AI is flagged (a warning to the model, and a note in the step log).
- Pages cannot forge Spidy's snapshot delimiters.
- Saving a memory needs your approval unless you clearly asked to remember something, because a page could otherwise plant lasting instructions.
- Chat replies cannot render images or non-web links, and the extension CSP blocks remote images, so a hijacked reply can't leak data through an image URL.

**Against costly or irreversible actions**
- Approval cards before buying, paying, sending, posting, deleting, submitting. Buttons are judged by what they say on the live page at that moment, not by an older snapshot, and the action is dropped if the element changes while the card is open.
- Pressing Enter needs approval too, except in search boxes, because it can send a message or a form. So do buttons with no readable name and buttons that post a form.
- Sensitive sites (banking, payments, password managers, account pages, government) need approval for **every** click or keystroke, even if risky-action prompts are off. You can add your own sites.
- A blocked-sites list: Spidy will not read or act on them, including after redirects, and will not take screenshots of them. Their titles and addresses are left out of tab lists, history and bookmark results. A blocked site embedded in another page is skipped too. (A page on another site that mentions or links to a blocked one can still be read.)
- Scheduled routines run unattended and **refuse** anything that would need approval. They work in their own background tabs and never change a tab you have open.
- Embedded frames follow the same rules as the page, including the rules for the site the frame comes from.
- Spidy deletes a memory without asking only when you told it to forget something.
- Step limit and a Stop button on every run.

**Against leaking secrets**
- Spidy never types into password, card, CVV, ID-number, PIN, one-time-code or similar fields.
- Values already in password, card, CVV, ID-number, PIN and one-time-code fields are never sent to the model; card numbers, ID numbers and common API keys in page text are redacted. Screenshots (only taken if you choose a vision model) are not redacted.
- The API key only travels to the configured https address; an insecure address is refused.

**Platform hardening**
- Spidy only opens `http(s)` pages (no `javascript:`, `data:`, `file:`, `chrome:` …).
- Strict extension CSP: no inline/remote scripts, no `<base>`, no form hijacking, network only over https or localhost.
- Only Spidy's own pages can talk to the agent; no external messaging.
- "Real input" (Chrome debugger) is an optional permission, off by default.
- An activity log shows everything Spidy did. Dependencies are checked with `pnpm audit`.

## What this does not protect against
- A page can still influence the AI in subtle ways. Detection is heuristic. Risky buttons are recognised by their wording in English and a number of other languages, so unusual wording can be missed. Approvals on risky and sensitive actions are the real safety net, so don't switch them off on sites you don't trust.
- The extension needs access to all websites to work. Don't use it with a Chrome profile that holds accounts you wouldn't trust an assistant with.
- Anyone with access to your unlocked computer can read the key from the browser profile. Revoke it at console.groq.com/keys or aistudio.google.com/apikey if the computer is lost.
- Chrome's wake-word recognition is Google's service, not Spidy's.

## Reporting a problem
Open an issue on the GitHub repository (don't include your API key).

Note: with Gemini on a free tier, Google's terms may allow prompts to be used to improve its products. Ollama keeps everything on your computer.
