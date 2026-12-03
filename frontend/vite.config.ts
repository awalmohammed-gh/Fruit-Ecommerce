import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Builds dist/sw.js from pwa/service-worker.js (build only; the dev server never registers a worker). It fills in:
 *   - SHELL: what a fresh start needs offline: the start page, the main script with the scripts and styles it imports
 *     straight away, the offline page and the logo. Pages' own code is stored the first time each page is opened.
 *   - RELEASE: a fingerprint of every built file name and of the worker itself, so each deployment that changes
 *     anything installs as a new version (and an unchanged one doesn't).
 */
function serviceWorker(): Plugin {
  return {
    name: 'greenfarm-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const entry = Object.values(bundle).find((file) => file.type === 'chunk' && file.isEntry)
      if (!entry || entry.type !== 'chunk') return this.error('No entry script for the service worker to store')
      const startup = new Set<string>()
      const visit = (name: string) => {
        const chunk = bundle[name]
        if (!chunk || chunk.type !== 'chunk' || startup.has(`/${name}`)) return
        startup.add(`/${name}`)
        chunk.viteMetadata?.importedCss.forEach((css) => startup.add(`/${css}`))
        chunk.imports.forEach(visit)
      }
      visit(entry.fileName)
      // The animation engine is a separate download (App.tsx loadMotion), but every page asks for it at startup.
      const motion = Object.values(bundle).find((file) => file.type === 'chunk' && !!file.facadeModuleId?.endsWith('/motionFeatures.ts'))
      if (!motion) return this.error('No animation engine chunk for the service worker to store')
      visit(motion.fileName)
      const template = readFileSync(new URL('./pwa/service-worker.js', import.meta.url), 'utf8')
      const shell = ['/index.html', '/offline.html', '/favicon.png', ...startup]
      const release = createHash('sha256').update(template).update(Object.keys(bundle).sort().join('\n')).digest('hex').slice(0, 12)
      const filled = template
        .replace('__RELEASE__', JSON.stringify(release))
        .replace('__SHELL__', JSON.stringify(shell))
        .replace('__ENTRY__', JSON.stringify(`/${entry.fileName}`))
      if (filled.includes('__RELEASE__') || filled.includes('__SHELL__') || filled.includes('__ENTRY__')) return this.error('Service worker placeholders were not filled')
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: filled })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
 const env = loadEnv(mode, process.cwd(), '')
 // The API also serves the sitemap, robots.txt and the app manifest from the site root.
 const api = env.API_PROXY_TARGET || 'http://localhost:5000'
 const proxy = { '/api': api, '/sitemap.xml': api, '/robots.txt': api, '/manifest.webmanifest': api }
 return {
  plugins: [react(), tailwindcss(), serviceWorker()],
  server:{port:5174, proxy},
  preview:{proxy}
 }
})
