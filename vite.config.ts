import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.config.ts'

export default defineConfig({
  plugins: [react(), tailwindcss(), crx({ manifest })],
  build: {
    // esnext keeps the page scripts free of injected helpers (they are serialized into tabs)
    target: 'esnext',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        sidepanel: 'src/sidepanel/index.html',
        options: 'src/options/index.html',
        permission: 'src/permission/index.html',
      },
    },
  },
  server: { cors: { origin: [/chrome-extension:\/\//] } },
})
