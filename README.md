# 🕷️ Spidy — your AI agent inside Chrome

Spidy lives in Chrome's side panel. Tell it what you want and it reads pages, searches,
clicks, types and manages your tabs for you. It is powered by [Groq](https://groq.com).

![Spidy at work](docs/search.png)

## Install (2 minutes)

1. Build it (or use the ready-made `spidy-extension.zip`):
   ```bash
   pnpm install
   pnpm build
   ```
2. Open `chrome://extensions`, turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `dist` folder (or the unzipped `spidy-extension` folder).
4. Spidy's Settings page opens. Paste your Groq API key from
   [console.groq.com/keys](https://console.groq.com/keys), click **Save** — it checks the key
   and lists the models available to you.
5. Click the Spidy icon in the toolbar (pin it first) or press **Ctrl+Shift+Y** / **⌘+Shift+Y**.

## Try it

- "Summarise this page"
- "What tabs do I have open? Close the YouTube ones"
- "Search Google for the best laptops under ₹60,000 and list the top 3"
- "On this site, find the contact email"
- "Fill in this form with name Asha, email asha@example.com"

## How it works

```
Side panel (React)  ──port──▶  Service worker (agent loop)  ──HTTPS──▶  Groq API
                                     │  chrome.tabs / chrome.scripting
                                     ▼
                              Web page (injected snapshot + action scripts)
```

1. You send a message. The agent gives Groq a system prompt (current tab, open tabs, rules) and the tools.
2. The model calls tools such as `read_page`. Spidy numbers every clickable element on the page
   (`[3] button "Search"`) so the model can say `click(3)`.
3. Each action returns a fresh page snapshot; older snapshots are dropped to keep requests small.
4. The loop repeats until the model answers in plain text (max 25 steps, configurable).

### Tools

| Group | Tools |
|---|---|
| Page | `read_page`, `click`, `type_text`, `select_option`, `scroll`, `press_key`, `wait` |
| Navigation | `navigate`, `web_search`, `go_back`, `reload` |
| Tabs | `list_tabs`, `open_tab`, `switch_tab`, `close_tabs` |

### Safety

- **Approval cards** before anything that looks irreversible: buy, pay, send, post, delete, submit…
- **Never types passwords or payment details** — password, card-number and CVV fields are blocked in the page script itself.
- Page text is treated as untrusted data (the prompt tells the model never to follow instructions found on pages).
- **Stop** button and a step limit on every request.
- Your API key is stored in `chrome.storage.local` and only sent to the API base URL in Settings.

## Project layout

```
src/
├─ background/        service worker: agent loop, Groq client, tools
│  ├─ agent.ts        the look → think → act loop, approvals, history
│  ├─ groq.ts         streaming chat completions, retries, model list
│  ├─ page-scripts.ts code injected into pages (snapshot + actions)
│  ├─ browser.ts      tab helpers, snapshot formatting, URL handling
│  ├─ history.ts      context trimming
│  ├─ prompts.ts      system prompt
│  └─ tools/          tool definitions (Zod schemas → Groq tools)
├─ sidepanel/         chat UI (React + Tailwind + Zustand)
├─ options/           settings page
└─ shared/            types, settings, logo
tests/
├─ unit/              Vitest
└─ e2e/               loads the extension in Chromium against a local test shop + fake Groq API
```

## Develop

```bash
pnpm dev          # Vite + hot reload; load dist/ as unpacked once
pnpm typecheck
pnpm test         # unit tests
pnpm build && pnpm e2e   # end-to-end (needs Playwright: pnpm add -D playwright && npx playwright install chromium)
```

## Tips

- **Model:** a large model with tool calling works best. If Groq's free tier rate-limits you,
  Spidy waits and retries automatically; picking another model in Settings can also help.
- Spidy can't control browser-internal pages (`chrome://…`, the Chrome Web Store).

## Roadmap

- [x] Phase 0–3: extension, Groq chat, browser control, page actions, approvals
- [ ] Phase 4: voice — push-to-talk with Groq Whisper, spoken replies, hotkey
- [ ] Phase 5: memory and routines (IndexedDB, scheduled tasks)
- [ ] Phase 6: polish — screenshot/vision fallback, `chrome.debugger` input for stubborn sites, history/bookmark tools
