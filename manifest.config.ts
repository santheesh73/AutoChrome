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
  side_panel: { default_path: 'src/sidepanel/index.html' },
  options_page: 'src/options/index.html',
  background: { service_worker: 'src/background/index.ts', type: 'module' },
  permissions: ['sidePanel', 'tabs', 'scripting', 'storage', 'activeTab'],
  host_permissions: ['<all_urls>'],
  commands: {
    _execute_action: {
      suggested_key: { default: 'Ctrl+Shift+Y', mac: 'Command+Shift+Y' },
      description: 'Open Spidy',
    },
  },
})
