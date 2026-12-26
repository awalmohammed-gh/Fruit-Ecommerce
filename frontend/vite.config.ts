import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import net from 'node:net'
import { defineConfig, loadEnv, type Connect, type Plugin, type Rolldown } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { ROUTE_HINTS } from './src/utils/routeHints.ts'
  
/** The chunk `name` and every chunk it imports straight away, added to `into`. */
function importsOf(bundle: Rolldown.OutputBundle, name: string, into = new Set<string>()) {
  const chunk = bundle[name]
  if (!chunk || chunk.type !== 'chunk' || into.has(name)) return into
  into.add(name)
  chunk.imports.forEach((next: string) => importsOf(bundle, next, into))
  return into
}

/**
 * Builds the route hints script (src/utils/routeHints.ts, build only) and loads it first thing in index.html: for the
 * address being opened it asks for that page's own scripts and styles, and its main picture, while the main script is
 * still downloading. Scripts the main script brings anyway are left out. A separate file, not inline: the site's
 * Content-Security-Policy (vercel.json) allows scripts from the site only. It is placed before the stylesheet, which
 * would otherwise hold it back until the styles arrive. The links match the ones Vite adds when the page loads
 * (crossorigin, rel), so each file is downloaded once.
 */
function routeHints(): Plugin {
  return {
    name: 'greenfarm-route-hints',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter((file): file is Rolldown.OutputChunk => file.type === 'chunk')
      const entry = chunks.find((chunk) => chunk.isEntry)
      if (!entry) return this.error('No entry script for the route hints')
      const loaded = importsOf(bundle, entry.fileName)
      const hints = ROUTE_HINTS.map((hint) => {
        const page = chunks.find((chunk) => chunk.facadeModuleId?.replaceAll('\\', '/').endsWith(`/src/${hint.page}`))
        if (!page) return this.error(`Route hints: no separate chunk for src/${hint.page}. Is it still loaded with lazyPage in App.tsx?`)
        const scripts = [...importsOf(bundle, page.fileName)].filter((name) => !loaded.has(name))
        const styles = [...new Set(scripts.flatMap((name) => [...((bundle[name] as Rolldown.OutputChunk).viteMetadata?.importedCss ?? [])]))]
        return [hint.path, scripts.map((name) => `/${name}`), styles.map((name) => `/${name}`), hint.image ?? null, hint.data ?? null]
      })
      const source = `/* GreenFarm route hints: see src/utils/routeHints.ts. */
(function () {
  var hints = ${JSON.stringify(hints)}, path = location.pathname, head = document.head;
  function link(rel, href, as, crossOrigin) {
    var element = document.createElement("link");
    element.rel = rel;
    if (as) element.as = as;
    if (crossOrigin) element.crossOrigin = "";
    element.href = href;
    return element;
  }
  for (var i = 0; i < hints.length; i++) {
    var match = path.match(new RegExp(hints[i][0]));
    if (!match) continue;
    var data = hints[i][4];
    if (data && window.fetch) {
      // The page's first API read, with the headers the app sends (frontApisRoute/client.ts), for earlyRead.ts.
      var read = data.replace("$1", match[1] || "");
      window.__greenfarmEarlyRead = { path: read, at: Date.now(), response: fetch("/api" + read, {
        credentials: "include", headers: { "Content-Type": "application/json", "X-GreenFarm-Request": "true" }
      }).catch(function () { return null; }) };
    }
    var image = hints[i][3];
    if (image) {
      var picture = link("preload", image.href, "image", false);
      if (image.srcset) picture.setAttribute("imagesrcset", image.srcset);
      if (image.sizes) picture.setAttribute("imagesizes", image.sizes);
      picture.setAttribute("fetchpriority", "high");
      head.appendChild(picture);
    }
    hints[i][1].forEach(function (href) { head.appendChild(link("modulepreload", href, null, true)); });
    hints[i][2].forEach(function (href) { head.appendChild(link("preload", href, "style", true)); });
    return;
  }
})();
`
      const fileName = `assets/route-hints-${createHash('sha256').update(source).digest('hex').slice(0, 8)}.js`
      this.emitFile({ type: 'asset', fileName, source })
      const html = bundle['index.html']
      if (!html || html.type !== 'asset') return this.error('No index.html for the route hints')
      const before = String(html.source)
      html.source = before.replace(/(<meta name="viewport"[^>]*>)/, `$1\n    <!-- Route hints: the opened page's own code and main picture, asked for early (vite.config.ts). -->\n    <script src="/${fileName}"></script>`)
      if (html.source === before) return this.error('Route hints: index.html has no viewport tag to place the script after')
    },
  }
}

/**
 * Builds dist/sw.js from pwa/service-worker.js (build only; the dev server never registers a worker). It fills in:
 *   - SHELL: what a fresh start needs offline: the start page, the main script with the scripts and styles it imports
 *     straight away, the route hints script, the offline page and the logo. Pages' own code is stored the first time
 *     each page is opened. It runs after routeHints (both "post"), so the hints script is in the bundle.
 *   - RELEASE: a fingerprint of every built file name and of the worker itself, so each deployment that changes
 *     anything installs as a new version (and an unchanged one doesn't).
 */
function serviceWorker(): Plugin {
  return {
    name: 'greenfarm-service-worker',
    apply: 'build',
    enforce: 'post',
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
      const hints = Object.keys(bundle).find((name) => name.startsWith('assets/route-hints-'))
      if (!hints) return this.error('No route hints script for the service worker to store')
      startup.add(`/${hints}`)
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
  // routeHints before serviceWorker: the worker stores the hints script it emits.
  plugins: [react(), tailwindcss(), routeHints(), serviceWorker(), waitForApi(api, Object.keys(proxy))],
  server:{port:5174, proxy},
  preview:{proxy}
 }
})
