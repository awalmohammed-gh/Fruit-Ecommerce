# Push notifications

GreenFarm can show its notices on a phone's or computer's lock screen while the site is closed. It uses the standard Web Push protocol with VAPID keys and the open-source `web-push` package (MPL-2.0, pinned at 4.0.0). No Firebase, OneSignal or other paid service is involved: the browser's own push service (Google for Chrome and Android, Mozilla for Firefox, Apple for Safari, Microsoft for Edge on Windows) carries each message, encrypted so that only the device can read it.

Push is an extra way to deliver the **existing** notices. Every notice is still saved and shown in the bell exactly as before ([NOTIFICATIONS.md](NOTIFICATIONS.md)). If push is off, broken or refused, nothing else changes.

## Settings

| Name | Where | What |
| --- | --- | --- |
| `VAPID_PUBLIC_KEY` | backend | The public key (URL-safe Base64, 65 bytes, starts with `B`). |
| `VAPID_PRIVATE_KEY` | backend only, **sensitive** | The private key (32 bytes). Never give it a `VITE_` prefix, never put it in frontend code, never commit it. |
| `VAPID_SUBJECT` | backend | How a push service can reach you: `mailto:you@example.com` or an `https://` address of the site (not localhost). |
| `VITE_VAPID_PUBLIC_KEY` | frontend build | The same public key as the backend. Optional: without it the page uses the key the server sends. If both are set and differ, the page refuses to subscribe, because every message would be rejected. |

Make a key pair once with `npx web-push generate-vapid-keys` and keep it: changing the pair makes every existing subscription useless (devices re-subscribe the next time the site is opened).

When none of the three backend settings is set, push is simply off and nothing is logged. When some are set but something is wrong (a missing name, a key of the wrong length, a public key that doesn't belong to the private key, a bad subject), the server starts normally with push off and logs one line naming the setting, never its value: `Push notifications are off: ...`. The checks are in `backend/services/pushConfig.ts`.

## Who receives what

A device is subscribed for one account type: the shopping account (`customer`), the delivery partner account (`partner`) or the admin account (`admin`). The account always comes from the sign-in, never from the request.

| Notice | Devices that receive it |
| --- | --- |
| A customer's own notice | That customer's devices |
| A seller notice (`vendor`) | Devices of every active team member whose role can see that kind of notice (orders, stock, listings, payouts, promotions), the same rule as the seller bell |
| A rider notice | That rider's devices |
| An admin notice (`recipient: 'admin'`) | The super admin's devices. Staff operators have their own accounts and dashboards and do not receive these. |
| A broadcast to customers or to everyone | The newest 5,000 customer devices; promotions only to devices that opted in |

Each device can switch categories on and off in its settings, and the bell's own mutes still apply (a customer who muted order notices gets no order push either). Promotions are **off until the person turns them on**.

### The question on entering

About two seconds after a signed-in person enters, a small card asks **Turn on notifications?**, with **Turn on** and **Not now**. Customers are asked in the store, sellers on their Home page (or in the store), riders in their workspace and the super admin in management. Guests are not asked, because every notice belongs to an account: they are asked once they sign in.

It is not shown:

- when push is off on the server (the VAPID settings above), or the browser can't do it or has blocked it;
- when this device already has notifications on for that account;
- at checkout, sign-in, account settings, forms, or a delivery that is being finished;
- for 7 days after **Not now** or a refusal, and for a year after notifications were turned off in the settings.

An iPhone or iPad in Safari is told how to add GreenFarm to the Home Screen, because Apple only allows push there. The code: `frontend/src/pwa/pushQuestion.ts` (when to ask), `frontend/src/components/pwa/PushQuestion.tsx` (the card), placed by `AppNotices.tsx`, which shows one notice at a time.

### What each device can choose

| Page | Group | Categories |
| --- | --- | --- |
| My Account → Notifications | Shopping | Orders and deliveries · Account and seller application · GreenFarm news · Offers and promotions (opt-in) |
| Seller → Notifications | Business | Orders · Stock · Listing reviews · Payouts · Product promotions |
| Delivery partner → Profile | Delivery | Deliveries · Payments and cash |
| Admin → Settings → Notifications Settings | Admin | New orders · Order updates · Failed or declined deliveries · Applications · Low stock · Payment and system alerts |

The list is in `backend/config/pushCategories.ts`.

## What a lock screen shows

A lock screen can be read by anyone holding the phone, so a push carries only a title (at most 80 characters), a short line (at most 160), an internal link and the notice ID. Payment, payout, security and system-alert notices show a generic line in place of their text (for example "A payment update is waiting for you in GreenFarm."). Any other line has references, codes, OTPs, PINs and phone-number-like digit runs removed. The full text stays in the bell, behind the sign-in. Links can only be a path on this site (`/my-orders/...`); anything else opens the home page, and the service worker checks this again before opening anything.

## How it is sent

1. `createNotification` (`backend/services/notifications.ts`) saves the notice as before, then calls `pushWhenSaved`.
2. Inside a transaction, the send waits until the transaction's session has ended, then re-reads the notice by ID. A notice that was rolled back is never sent.
3. `backend/services/pushDelivery.ts` finds the devices with a few batched queries, sends 10 at a time in the background (`waitUntil` on Vercel), retries once after a second on a timeout, 429 or 5xx, and records the results in one `bulkWrite`. A device the push service reports as gone (404 or 410) is deleted; one that fails 15 times in a row is deleted.
4. Orders, payments and every other request never wait for this and never fail because of it. Failures are logged as a count and status codes only, never an address or a key.

There is no queue: a message that still fails after the retry is not sent again, and the bell still has the notice. A queue (for example Redis) would need approval.

## Browsers and phones

- **Android, Windows, Mac, Linux**: Chrome, Edge, Firefox and Samsung Internet work in the browser and in the installed app.
- **iPhone and iPad**: only from the Home Screen app, on iOS or iPadOS 16.4 or newer. The settings page explains how to add GreenFarm to the Home Screen (Share → Add to Home Screen) and to open it from there. In Safari itself there is no push.
- Push needs the production site over HTTPS. The development preview and plain `http://` addresses say so instead of offering the switch.
- If notifications were blocked, the page explains how to allow them again in the browser's site settings.
- The browser asks for permission only when the person presses **Turn on**, never on page load.
- GreenFarm's own question (next section) never leads to a permission prompt without that press.

## The service worker

`frontend/pwa/service-worker.js` (served as `/sw.js`) was extended, not replaced:

- `push` shows one notification per notice (the notice ID is its tag, so a repeat replaces it) and tells any open GreenFarm tabs, which refresh the bell and the live screens at once.
- `notificationclick` brings forward a tab already on that page, otherwise sends an open tab there, otherwise opens a new window, always on this site.
- `pushsubscriptionchange` re-subscribes with the same key when the browser renews a subscription; the page also re-registers on its next visit and checks once a day that its subscription is still known.

Signing out removes that account's subscription from the server (waiting at most 1.5 seconds, so signing out is never held up) and, when no other account on the device still uses push, from the browser too.

## Server routes

Under `/api/notifications/push`, `/api/admin/notifications/push` and `/api/delivery/notifications/push`, each behind that account's sign-in:

| Method | Route | Action |
| --- | --- | --- |
| POST | `/status` | Whether push is available, the public key, and this device's subscription and categories (the endpoint is sent in the body, not the address) |
| POST | `/subscribe` | Save or update this device (201 new, 200 updated, 503 when push is off). Only the push services listed above are accepted as addresses. A device moving to another account starts with fresh choices. At most 10 devices per account; the oldest is removed. |
| PATCH | `/preferences` | Switch categories for this device |
| POST | `/unsubscribe` | Remove this device |
| POST | `/test` | Send a test notification to this device (10 per 15 minutes) |

Subscription changes are limited to 60 per 15 minutes per account.

## Database

One new collection, `pushsubscriptions` (`backend/models/PushSubscription.ts`), with three indexes built automatically at startup:

- `{ endpoint: 1, accountType: 1 }` unique: one record per device and account type;
- `{ accountType: 1, accountId: 1, updatedAt: -1 }`: an account's devices, newest first, and broadcasts;
- `{ expiresAt: 1 }` with TTL: a device not seen for 120 days is removed by MongoDB itself.

No existing collection or document is changed.

## Tests

- `backend/tests/push-config.test.ts`: the settings checks.
- `backend/tests/push.test.ts`: sign-in and push-off answers, validation, ownership and takeover, customer mutes, rollback, seller roles, riders, admin switches, broadcasts and the promotions opt-in, gone and failing devices, the test button and lock-screen text. Uses a stand-in sender; nothing leaves the machine.
- `frontend/tests/push-question.test.ts`: whose page it is, where the question keeps quiet, and that "Not now" and turning off are respected.
- `frontend/tests/push.test.ts`: which devices can turn push on, key handling, what the page remembers, live screens checking on a push, and the service worker's push, click and renewal handlers in a sandbox.

## Limits

- iPhone and iPad need the Home Screen app and iOS 16.4+.
- Broadcasts reach at most the newest 5,000 devices per notice.
- No retry queue beyond one immediate retry.
- Staff operators do not receive the super admin's notices.
- Notices for things GreenFarm doesn't do yet (product boosts, failed payouts, support messages, "rider arriving") will be pushed automatically once they are created as notices.
