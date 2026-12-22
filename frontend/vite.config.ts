import { createHash } from 'node:crypto'
import { copyFileSync, readFileSync } from 'node:fs'
import net from 'node:net'
import { join } from 'node:path'
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite'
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
      // The launch screen's logo (index.html) too, so the installed app starts the same way offline.
      const shell = ['/index.html', '/offline.html', '/favicon.png', '/icons/pwa-192.png', ...startup]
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

/**
 * Copies the finished start page to dist/404.html. Vercel sends that file, with a real 404 status, for every address
 * that isn't in the page list in vercel.json; being the app itself, it then shows the store's not-found page.
 */
function notFoundPage(): Plugin {
  let outDir = ''
  return {
    name: 'greenfarm-not-found-page',
    apply: 'build',
    configResolved: (config) => { outDir = join(config.root, config.build.outDir) },
    writeBundle: (options) => { const dir = options.dir ?? outDir; copyFileSync(join(dir, 'index.html'), join(dir, '404.html')) },
  }
}

/**
 * Holds requests for the API while it isn't accepting connections, instead of letting the proxy fail them with
 * ECONNREFUSED. The API (`tsx watch` in backend/) restarts whenever a backend file changes, and is closed for a few
 * seconds while it reconnects to MongoDB; requests made then now simply wait for it. If it is still down after
 * WAIT_MS (not started, or crashed), the request gets a plain 503 the storefront shows as a friendly message, and
 * the terminal gets one line saying how to start it, not a stack trace per request.
 */
function waitForApi(target: string, paths: string[]): Plugin {
  const WAIT_MS = 20_000
  const { hostname, port, protocol } = new URL(target)
  const address = { host: hostname.replace(/^\[|\]$/g, ''), port: Number(port || (protocol === 'https:' ? 443 : 80)) }
  const accepting = () => new Promise<boolean>((resolve) => {
    const socket = net.connect(address)
    const done = (up: boolean) => { socket.destroy(); resolve(up) }
    socket.setTimeout(1000, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
  let warnedAt = 0
  const middleware: Connect.NextHandleFunction = async (req, res, next) => {
    if (!paths.some((path) => req.url === path || req.url?.startsWith(`${path}/`) || req.url?.startsWith(`${path}?`))) return next()
    const until = Date.now() + WAIT_MS
    while (!(await accepting())) {
      if (Date.now() >= until || req.destroyed) {
        if (req.destroyed) return
        if (Date.now() - warnedAt > 30_000) {
          warnedAt = Date.now()
          console.warn(`\n  The API at ${target} isn't running. Start it with "npm run dev" in the backend folder.\n`)
        }
        res.statusCode = 503
        res.setHeader('Content-Type', 'application/json')
        res.setHeader('Retry-After', '5')
        return res.end(JSON.stringify({ message: "GreenFarm can't be reached right now. Please try again in a moment." }))
      }
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
    next()
  }
  return {
    name: 'greenfarm-wait-for-api',
    // Middlewares added here run before Vite's own, including the proxy.
    configureServer: (server) => { server.middlewares.use(middleware) },
    configurePreviewServer: (server) => { server.middlewares.use(middleware) },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
 const env = loadEnv(mode, process.cwd(), '')
 // The API also serves the sitemap, robots.txt and the app manifest from the site root.
 const api = env.API_PROXY_TARGET || 'http://localhost:5000'
 // Keep the storefront Host for the local API's same-origin check. Remote targets need their own Host for routing.
 const localApi = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(api).hostname)
 const target = { target: api, changeOrigin: !localApi }
 const proxy = { '/api': target, '/sitemap.xml': target, '/robots.txt': target, '/manifest.webmanifest': target }
 return {
  plugins: [react(), tailwindcss(), serviceWorker(), notFoundPage(), waitForApi(api, Object.keys(proxy))],
  server:{port:5174, proxy},
  preview:{proxy}
 }
})
