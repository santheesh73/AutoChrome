# Spidy privacy policy

_Last updated: 2026-12-20_

Spidy is a browser extension that lets an AI model read and act on web pages for you. It has no server of its own. The developer does not receive, store or sell any of your data.

## What Spidy sends, and to whom
When you give Spidy a task, it sends the following to the AI provider **you choose in Settings** (Groq, Google Gemini, a local Ollama model, or an OpenAI-compatible address you enter):

- your message and the recent conversation;
- text and a numbered list of clickable elements from the page Spidy is working on (card numbers, ID numbers and API secrets are removed first);
- results of tools Spidy runs on your behalf, such as the list of open tabs, matching browsing-history or bookmark entries, or an optional screenshot when you enable a vision model;
- the memories you saved, if relevant.

Your API key is sent only to the provider's address, over https. With Ollama, requests go to your own computer.

**Voice.** If you use the microphone, the recording is sent to Groq for speech-to-text, using your Groq key. The optional "Hey Spidy" wake word uses Chrome's built-in speech recognition, which may send audio to Google while listening. It is off by default.

Each provider handles data under its own terms. For example, free tiers of some providers may use prompts to improve their products. Avoid using Spidy on private pages with such a provider, or add those sites to Spidy's **Blocked sites** list.

## What Spidy stores on your device
Everything below stays in your browser profile (`chrome.storage`) and never leaves your device except as described above:

- your settings and API keys (local storage, not synced);
- memories you asked Spidy to keep, and saved routines;
- an activity log of Spidy's actions (last 200 entries);
- the current chat history (session storage, cleared when the browser closes).

**Settings → Privacy and security → Delete everything** erases all of it.

## What Spidy does not do
- It does not collect analytics, telemetry or crash reports.
- It does not sell data or use it for advertising or creditworthiness.
- It does not run remote code.
- It never types into password, card, one-time-code or similar fields.
- It asks for your approval before buying, sending, posting, deleting or submitting, and before acting on banking and other sensitive sites.

## Permissions
Spidy requests broad access because it works on whatever site you ask it to. The reason for each permission is listed in the extension's store page and in `store/PERMISSIONS.md`. Spidy only reads or acts on a page when you give it a task.

## Contact
Questions: open an issue at https://github.com/santheesh73/AutoChrome/issues
