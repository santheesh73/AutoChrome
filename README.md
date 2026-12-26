# 🕷️ Spidy — your AI agent inside Chrome

Spidy lives in Chrome's side panel. Tell it what you want and it reads pages, searches,
clicks, types and manages your tabs for you. It runs on the AI provider you choose: [Groq](https://groq.com), Google Gemini, a local Ollama model, or any OpenAI-compatible API.

![Spidy at work](docs/search.png)

## Install (2 minutes)

1. Build it (or use the ready-made `spidy-extension.zip`):
   ```bash
   pnpm install
   pnpm build
   ```
2. Open `chrome://extensions`, turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `dist` folder (or the unzipped `spidy-extension` folder).
4. Spidy's Settings page opens. Pick a provider (Groq, Gemini, Ollama or Custom) and paste its API key
   ([Groq keys](https://console.groq.com/keys), [Gemini keys](https://aistudio.google.com/apikey); Ollama needs none), click **Save** — it checks the key
   and lists the models available to you.
5. Click the Spidy icon in the toolbar (pin it first) or press **Ctrl+Shift+Y** / **⌘+Shift+Y**.

## Access and workspace

In Settings → Privacy and security, allow the websites you want Spidy to use. History and bookmarks have separate switches. To resume a read-only task after closing Chrome, enable restart recovery and save. Reopen the original URL and choose Recover in Library with the same provider selected.

- **Library** saves searchable chats on this computer and exports CSV, Excel or PDF files.
- **Workflows** records chat requests for replay. Separate requests with a line containing three hyphens. Use {{topic}} to prompt for a value.
- **Usage** tracks up to 500 chat calls. Enter per-model prices in Settings for cost estimates.
- **Local voice** requires an OpenAI-compatible transcription service on localhost or 127.0.0.1. Transcripts go to your chat provider.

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
| Chrome data | `search_history`, `search_bookmarks`, `add_bookmark` |
| Memory | `remember`, `forget` |
| Vision (optional) | `look_at_screen` — screenshot answered by an image-capable Groq model |

### Safety

Spidy treats web pages as hostile. Highlights (full list in [SECURITY.md](SECURITY.md)):

- **Approval cards** before anything irreversible, and before *every* action on banking, payment, account and government sites (plus any you add). A **blocked-sites** list makes Spidy ignore a site completely.
- **Prompt-injection defences:** page text is untrusted, instructions aimed at AI are flagged and ignored, memories can't be planted without your OK, replies can't load images.
- **Secrets stay out:** never types passwords, card/ID numbers or one-time codes; card and ID numbers are removed from pages before the AI sees them.
- **Safe plumbing:** only http(s) pages; the API key goes only to an https address; strict extension CSP; scheduled routines refuse anything needing approval.
- **Activity log** and **Delete everything** in Settings.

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
pnpm build && pnpm e2e   # end-to-end (needs Playwright: pnpm exec playwright install chromium)
```

## Tips

- **Model:** a large model with tool calling works best. If Groq's free tier rate-limits you,
  Spidy waits and retries automatically; picking another model in Settings can also help.
- Spidy can't control browser-internal pages (`chrome://…`, the Chrome Web Store).

## Voice, memory and routines

- **Voice:** tap the mic (or **Ctrl+Shift+U**). Spidy records, stops after a pause, transcribes with Groq Whisper and answers; replies are read aloud when you spoke (configurable). Chrome asks for mic access once, in a small tab.
- **Wake word:** turn on "Hey Spidy" in Settings → Voice. While the side panel is open Spidy listens for its name (Chrome's built-in speech recognition), chimes, and then listens for your request — or acts at once on "Hey Spidy, what tabs do I have open?". It can't work with the panel closed, because Chrome won't let an extension open the panel by voice.
- **Memories:** "remember I'm Asha and I prefer Amazon.in". Manage them in Settings. Passwords and card numbers are refused.
- **Routines:** save prompts under Settings → Routines. Run them from the ⚡ menu, or schedule them (daily / every N minutes). Scheduled runs happen in the background, post a notification when done, and skip anything needing approval. They use their own background tabs, so the page you are on is left alone.
- **Real input (optional):** Settings → "Real mouse and keyboard input" uses `chrome.debugger` for sites that ignore synthetic events. Chrome shows a debugging bar while it works.
- Works inside open shadow DOM (web components).

## Testing

`pnpm test` (unit), `pnpm build && pnpm e2e` (30+ checks with a fake model API), and `node tests/e2e/live.mjs` (real API; set `SPIDY_PROVIDER=gemini` for Gemini, and `GROQ_API_KEY` or the provider's key).
The live run passed with `openai/gpt-oss-120b`: chat, page reading, search, approval cards, memory, history and vision.

## Notes

- Groq free-tier limits (~8k tokens/min) can slow multi-step tasks; Spidy retries automatically, and sends less of a page when it is too long for the plan.
- Run `node tests/e2e/restart.mjs` after building to check fresh permissions and recovery across browser restarts.

## Providers
| Provider | Key | Notes |
|---|---|---|
| Groq | needed | Fast. Default model `openai/gpt-oss-120b`. Free tier is rate limited. Also does voice. |
| Gemini | needed | Chat, tools and vision with the same model. On free tiers Google may use prompts to improve its products, so avoid private pages. Voice needs a separate Groq key (Settings → Voice). |
| Ollama | none | Runs on your computer; start it with `OLLAMA_ORIGINS=chrome-extension://* ollama serve`. Pick a model that supports tool calling. Voice needs a Groq key. |
| Custom | usually | Any OpenAI-compatible `https://` address. |

## Light mode
Settings → Model → **Light mode** sends smaller page snapshots (30 elements and ~800 characters instead of 80 and ~2,500), shortens older tool results and keeps a shorter history and fewer memories in the prompt. Use it when you hit rate limits such as Groq's free tier. Spidy may miss things lower on a long page; ask it to read the whole page for long articles.

## Chrome Web Store
`pnpm webstore` builds and checks `spidy-webstore.zip`. Listing text, privacy policy, permission reasons, screenshots and submission steps are in `store/` (start with `store/SUBMIT.md`). Regenerate the screenshots with `node scripts/store-assets.mjs`.

## Website
`site/` is a static landing page with an **Add to Chrome** button (no build step; host the folder anywhere: Vercel, Netlify, GitHub Pages). Until Spidy is published in the Chrome Web Store, the button downloads the extension and shows the install steps. After publishing, put the store address in `site/config.js` (`STORE_URL`) and the button goes straight to the store. `pnpm site` refreshes the bundled zip; `pnpm site:test` checks the page in Chrome, Firefox and mobile.

## Themes
Settings → Appearance: **System** (follows your computer), **Dark** or **Light**. It applies to the side panel and the Settings page.
