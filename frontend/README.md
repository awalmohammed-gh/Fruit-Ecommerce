# GreenFarm frontend

The web app for GreenFarm, a grocery delivery store serving all of Ghana. One React app serves three areas:

| Area | Start page | Who uses it |
| --- | --- | --- |
| Storefront | `/` | Customers: browse, cart, checkout, orders and tracking, account settings |
| Admin | `/admin/dashboard`, signed in at a secret address | The store admin: products, orders, inventory, deliveries, reports, settings |
| Delivery partner | `/delivery-partner/dashboard` | Partners: assigned deliveries, history, profile |

The admin signs in at a secret address (`ADMIN_LOGIN_PATH`, set on the backend). The app asks the server whether an unknown address is it (`src/routes/AdminEntry.tsx`), so the address never appears in the built files. Signed-out admin pages and `/admin/login` show the ordinary not-found page.

All data comes from the API in `../backend` (see `backend/README.md`). The frontend never stores sign-in tokens: requests send the API's HTTP-only cookies.

Built with React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Leaflet (delivery maps) and Motion (animations).

## Run locally

1. Start the API first (`npm run dev` in `backend`, port 5000 by default).
2. In this folder, run `npm install`, then `npm run dev`. The app opens on http://localhost:5174.

Vite forwards `/api`, `/sitemap.xml`, `/robots.txt` and `/manifest.webmanifest` to the API. Copy `.env.example` to `.env` to change where they go:

| Variable | Default | Purpose |
| --- | --- | --- |
| `API_PROXY_TARGET` | `http://localhost:5000` | Where the dev and preview servers forward API requests |
| `VITE_API_URL` | `/api` | API address used by the built app. Leave it as `/api` when the API is served from the same site |

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload |
| `npm run build` | Type-checks, then builds to `dist/` (including the service worker `dist/sw.js`) |
| `npm run preview` | Serves the built app locally, with the same API forwarding |
| `npm run lint` | ESLint |
| `npm test` | Unit tests in `tests/`, run with Node's built-in test runner |

Before pushing, run `npm run build`, `npm run lint` and `npm test`.

## Folders

| Folder | Contents |
| --- | --- |
| `src/pages` | Storefront pages, plus `admin/` and `delivery/` for the other two areas |
| `src/components` | Shared components (navigation, cart, notifications bell, landing sections, admin parts) |
| `src/layout` | Storefront header, footer and page frame |
| `src/context` | Signed-in customer, admin and partner, cart, addresses, admin preferences |
| `src/frontApisRoute` | Every call to the API, one file per area |
| `src/hooks`, `src/utils` | Data loading, pricing estimates, notification polling and other helpers |
| `src/routes` | Guards for customer-only and admin-only pages |
| `src/pwa`, `pwa/` | Installable app and offline support. `pwa/service-worker.js` is the template the build turns into `sw.js` |
| `public/` | Logo and app icons, the offline page and local catalogue pictures |
| `tests/` | Unit tests |

## Installable app and offline use

The production build registers a service worker; the dev server does not. Pages always try the network first; when it fails, the stored start page or `offline.html` is shown. Built scripts and styles, plus the public pictures in `content/` and `icons/`, are kept for reuse. Nothing under `/api/` is ever stored, so no account, cart or order data stays on the device. Each deployment that changes any file installs as a new version. The full rules are at the top of `pwa/service-worker.js`.

When testing a new build locally, use a fresh browser profile or clear the site's data, or the previous build may be served from the cache.

## Deployment

The repository deploys to Vercel as two services, this app and the API, configured in `vercel.json` at the repository root. Pushing to `main` deploys to production. Other branches get preview deployments.

## More documentation

- `backend/README.md`: API routes, security, rate limits and environment variables
- `NOTIFICATIONS.md`: the notification bell, polling and the admin notice switches
- `CUSTOMER_SETTINGS.md`: the customer account page
- `PERFORMANCE_AUDIT.md`: load-time measurements and remaining speed-ups
