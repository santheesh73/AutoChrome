# Permission justifications (paste into the Web Store "Privacy practices" tab)

**Single purpose:** Spidy is an AI assistant that carries out browsing tasks the user asks for (reading pages, searching, clicking, typing, managing tabs) from the browser's side panel.

| Permission | Why it is needed |
|---|---|
| `sidePanel` | Shows the Spidy chat in the browser's side panel. |
| `tabs` | Lists, opens, switches and closes tabs, and reads the title and address of the tab Spidy is working in. |
| `scripting` | Injects small functions into the page the user asked Spidy to work on, to read its text and elements and to click, type, scroll and select. No remote code is loaded; all code ships in the package. |
| `activeTab` | Lets Spidy act on the tab the user has open when they invoke it. |
| `storage` | Saves settings, API key, memories, routines, chat history and the activity log on the device. |
| `history` | Lets Spidy answer "what was that page I visited yesterday?" by searching browsing history, only when the user asks. |
| `bookmarks` | Lets Spidy find and, when asked, add bookmarks. |
| `alarms` | Runs routines the user scheduled (daily or every N minutes). |
| `notifications` | Tells the user when a scheduled routine has finished. |
| `host_permissions: <all_urls>` | The user can ask Spidy to work on any website, so it must be able to read and act on any page. It acts only on a task from the user, never in the background without a schedule the user created, and the user can block sites in Settings. |
| `debugger` (optional) | Not granted at install. Requested only if the user turns on "Real input" in Settings, for sites that ignore ordinary clicks. It is used solely to send mouse and keyboard events to the tab Spidy is working in. |
| Microphone (page permission) | Used only when the user taps the mic or enables the wake word. |

**Remote code:** none. **Data use:** see `store/PRIVACY.md`; no data is sold, and none is used for unrelated purposes.
