declare const process: { env: Record<string, string | undefined> }

import { defineManifest } from '@crxjs/vite-plugin'
import pkg from './package.json' with { type: 'json' }

export default defineManifest({
  manifest_version: 3,
  name: 'Spidy',
  version: pkg.version,
  description: 'Spidy — your AI agent inside Chrome. Talk to it and it browses, clicks, types and summarises for you.',
  icons: {
    16: 'public/icons/icon16.png',
    32: 'public/icons/icon32.png',
    48: 'public/icons/icon48.png',
    128: 'public/icons/icon128.png',
  },
  action: {
    default_title: 'Open Spidy',
    default_icon: { 16: 'public/icons/icon16.png', 32: 'public/icons/icon32.png' },
  },
  // No inline or remote scripts, no plugins, no <base>/form hijacking, no remote images (data can't leak via image URLs),
  // and network calls only over https (or to this computer, for local models).
  content_security_policy: {
    extension_pages:
      "script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; img-src 'self' data:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*",
  },
  side_panel: { default_path: 'src/sidepanel/index.html' },
  options_page: 'src/options/index.html',
  background: { service_worker: 'src/background/index.ts', type: 'module' },
  permissions: [
    'sidePanel', 'tabs', 'scripting', 'storage', 'activeTab', 'alarms', 'notifications',
    ...(process.env.SPIDY_TEST_DEBUGGER ? ['debugger' as const] : []),
  ],
  // Only requested if the user turns on "Real input" in Settings.
  // (Test builds with SPIDY_TEST_DEBUGGER=1 get it up front, because tests can't click Chrome's prompt.)
  optional_permissions: ['history', 'bookmarks', ...(process.env.SPIDY_TEST_DEBUGGER ? [] : ['debugger' as const])],
  optional_host_permissions: ['<all_urls>'],
  commands: {
    _execute_action: {
      suggested_key: { default: 'Ctrl+Shift+Y', mac: 'Command+Shift+Y' },
      description: 'Open Spidy',
    },
    'voice-input': {
      suggested_key: { default: 'Ctrl+Shift+U', mac: 'Command+Shift+U' },
      description: 'Talk to Spidy (opens the panel and starts listening)',
    },
  },
})
