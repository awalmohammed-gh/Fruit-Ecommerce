# Notifications

Notifications use MongoDB, the existing JWT HTTP-only account cookies, and normal HTTP polling. No notification data is persisted in browser storage, and no WebSockets or background server timers are used.

## Using the feature

- Signed-in customers, admins, and delivery partners have a notification bell in their header.
- The bell displays the current account's unread count. Its panel supports reading individual notices, marking the visible page as read, deleting individual notices (the bin icon), and viewing older pages.
- **Select** switches the panel into select mode: tick notices (or **Select all** on the current page), then **Mark read** or **Delete**. Deleting asks for confirmation first. Only notices still on screen are acted on, so one that arrives or disappears meanwhile is never included by mistake. Escape steps back one level: the confirmation, then select mode, then the panel.
- Deleting is per account and can't be undone: the notice disappears from that account's bell for good, but a broadcast stays for everyone else, and nothing is removed from the database before its normal 90-day expiry.
- Clicking a linked notification marks it as read on the server before navigating. Failed reads leave the notice available and display an error.
- Admins with the notifications permission send broadcasts from **Notifications → Send to customers** (`/admin/notifications?tab=send`; `/admin/settings?section=notifications` still leads there). Choose **All Customers** or **Everyone**, enter a title and message, select or enter a type, and optionally supply a local page path.
- Sellers and administrators also have a full page, the Notification Center (below). The admin bell's panel links to it with **See all**.

## Ownership and audience

`individual` requires both a recipient ID and a recipient account type. `customers` includes only customer accounts. `all` includes customers, the admin, and delivery partners.

Every query derives its identity from the relevant authenticated cookie. Supplying another user's ID cannot change the scope. The account type is part of the identity because the existing admin is an environment-backed account with ID `admin`, while customers and partners use MongoDB IDs.

`NotificationReceipt` stores each account's independent `readAt` and `dismissedAt`, with a unique index on notification/account type/account ID. Reading or dismissing a broadcast never changes another account's state or deletes the broadcast.

## Seller team notices (marketplace Phase 9)

A fourth audience, `vendor`, carries notices for one seller business: new, cancelled and delivered orders, stock running low or out at the business's own level, and GreenFarm's listing review decisions. A vendor notice has a `vendorId`, never a private recipient, and optionally a `permission`. Only active members whose permissions include it see it, so catalogue staff never get order notices.

These notices appear only in the seller workspace (`/seller/:slug/notifications`, with a sidebar badge), never in the customer, admin or delivery bells. They are served by `GET /api/vendors/:slug/notifications` (`?before=` for older pages), `GET /api/vendors/:slug/notifications/unread-count`, `PATCH /api/vendors/:slug/notifications/:id/read` and `PATCH /api/vendors/:slug/notifications/read-all`.

The business and the permissions come from the member's verified membership. Read state is a `NotificationReceipt` for the member's own customer account, so it is per person. A seller's own order changes notify the customer but not the seller's team. See MARKETPLACE_PHASE_9_SELLER_DASHBOARD.md.

## Notification Center (seller and management, 2026-12-25)

One page design for both, built after the owner's picture: `/seller/:slug/notifications` (every team member) and `/admin/notifications` (every administrator; it used to need the notifications permission, which now only opens the **Send to customers** tab). The shared parts are in `frontend/src/components/notifications/center/`.

- **Inbox**: a chip per kind with counts, a search box, notices under Today, Yesterday and Earlier, and on each notice a button that says where it goes, a tick box and a menu (Mark as read or unread, Delete). **Mark all as read** and **Delete selected** (with a confirm step) act for that person only. Opening a notice marks it read.
- **Kinds** are worked out on the server (`backend/services/notificationInbox.ts`), so the filter, the counts and each label agree. Seller: Orders (`vendor-order`), Store (`vendor-stock`, `vendor-listing`, `vendor-team`), Earnings (`vendor-money`), Promotions (`vendor-promotion`), System (anything else, and the seller agreement notices, which are money notices that open the agreements page). Management: Orders, Deliveries, Stock, Sellers, Payments & alerts, System (broadcasts and anything else).
- **Action required**: on the newest notice asking the owner to accept the seller agreement, while it isn't accepted. Only the owner (`payouts:write`) sees it; older reminders show **Read agreement**.
- **Search** matches the title and message as plain words (special characters are escaped), at most 80 characters. Counts and search cover the newest 5,000 notices a person can see, which is far more than 90 days hold today.
- **Side column**: push on this device (Enabled, Off with a **Turn on** button, Blocked, or why it isn't possible here) with a switch per kind, and a note on what lock screens never show. The **Notification Settings** tab has the full push settings (with help for blocked browsers and iPhones) and, for sellers, who in the team gets which notices; for management it is the same section as Settings → Notifications Settings. Both use `usePushDevice`, so they always agree.
- The page refreshes by itself when a push arrives, when the bell finds new notices and when the window comes back into view. A change made on the admin page makes the header bell count again (`NOTICES_CHANGED_EVENT`).

Seller routes (any active member, from the verified membership only): `GET /api/vendors/:slug/notifications?kind=&unread=1&q=&before=` (returns `counts` and `actionRequired` too), `PATCH …/:id/unread` and `PATCH …/dismiss` with `{ "ids": [...] }` (1 to 100; IDs the member can't see are skipped). Management: `GET /api/admin/notifications/inbox` with the same parameters, `PATCH /api/admin/notifications/:id/unread`, and `PATCH /api/admin/notifications/read-all` with `{ "all": true }` for everything unread.

## APIs

Use the account-specific base path:

| Account | Base path |
| --- | --- |
| Customer | `/api/notifications` |
| Admin | `/api/admin/notifications` |
| Delivery partner | `/api/delivery/notifications` |

Each base path provides:

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/` | Recent, incremental, or older notifications and unread count |
| GET | `/unread-count` | Current account's unread count |
| PATCH | `/:id/read` | Mark an authorized notification read |
| PATCH | `/:id/unread` | Mark an authorized notification unread again |
| GET | `/inbox` | Admin only: the Notification Center's page of notices, with kinds, counts and search |
| PATCH | `/read-all` | Mark only authorized IDs in the submitted `{ "ids": [...] }` read (the visible page or a selection), or `{ "all": true }`: everything unread |
| PATCH | `/dismiss` | Delete (dismiss) up to 100 submitted `{ "ids": [...] }` for the current account; IDs it can't see are skipped |
| DELETE | `/:id` | Dismiss a notice for the current account |
| POST | `/broadcast` | Admin only; accepts title, message, audience, type, and optional link |

List parameters: `limit` defaults to 20 and is capped at 50; `page` supports conventional history pagination; `before` is the history sequence cursor; `since` is the incremental sequence cursor. `since` and `before` cannot be combined. Optional `known` IDs synchronize read/dismissal state for already displayed notices without returning the history again. The response includes `cursor`, `nextBefore`, `hasMore`, `states`, and `removedIds`.

The UI supplies `X-Notification-Owner` as an additional account-switch guard. The header does not grant authorization. A mismatched authenticated account receives 409. Mutation APIs retain the application's existing CSRF protections. Links must be local page paths and cannot contain credential or private-code query parameters.

## Polling and retention

The UI loads the latest 20 notices, then polls every five seconds after each completed request using `since`. Incremental backlogs are drained in bounded pages. Only the recent page and the displayed history page are retained in React memory. Hidden tabs pause polling; returning to a visible tab fetches immediately. Network failures preserve the displayed list and retry on the next interval. Logout aborts requests and removes polling listeners/timers. Responses from an old account or unmounted store are ignored.

Notification creation increments a durable sequence counter in the same MongoDB transaction as the notification and, where applicable, its business event. This prevents concurrently committed events from falling behind an already consumed polling cursor. The existing application already requires MongoDB Atlas or a replica set for transactions; startup initializes the counter and indexes.

Notifications and receipts expire after 90 days through MongoDB TTL indexes. Queries also exclude expired notices immediately, without waiting for asynchronous TTL cleanup. Audience, recipient, creation time, sequence, and receipt lookup indexes support the feed and unread-count queries.

## Existing event integrations

The reusable `backend/services/notifications.ts` service supports individual and broadcast notices with flexible type strings. It is connected to order placement, admin order status changes, customer and automatic cancellation, delivery assignment/reassignment and cancellation, delivery progress, successful cash payment, and delivery-partner applications. Order creation retries do not duplicate notifications, and rolled-back business transactions leave no notification behind.

## Management notices and their switches

The admin chooses which notices appear in their bell under **Settings → Notifications Settings**. Each switch has its own notice type, and all are on by default:

| Switch | Type | Sent when |
| --- | --- | --- |
| New orders | `new-order` | A customer places an order |
| Low stock | `low-stock` | An order takes a product below the low-stock limit, or sells its last unit. Only the order that crosses the line sends it. |
| New delivery applications | `delivery-application` | Someone applies to become a delivery partner |
| Failed deliveries | `delivery-failed` | A partner reports a failed delivery or declines one |
| Important system alerts | `system-alert` | The admin sign-in is locked after repeated wrong passwords (real admin email only), the admin password changes, or an unconfirmed order is cancelled automatically |

Switching a type off hides it from the admin's feed and unread count without deleting anything; switching it back on shows what arrived in the meantime. Other admin notices (delivered and customer-cancelled orders, which keep type `order`, and broadcasts) are always shown. Notices created before these types existed keep their old types and expire normally.

The low-stock limit (**Settings → Preferences**, default 10) is saved to the admin's account with the other preferences, so the dashboard and the notices use the same value. Low-stock and order notices are written in the order's transaction, so a failed order leaves none behind. Notices are in-app only; no email is sent for them.

The project has no separate manager role or inquiry submission flow. Existing admin permissions are reused; no new role or unrelated inquiry system has been introduced.

## Verification

Run `npm test` and `npm run build` in both `backend` and `frontend`, plus `npm run lint` in `frontend`.

The backend suite covers cookie authentication, private-ID access attempts, audience rules, independent broadcast receipts, concurrent reads, authorized visible-page reads, dismissals, link validation, incremental/history pagination, expiry, transactional ordering/rollback, order and delivery/payment events, and login persistence. Frontend tests cover polling, hidden tabs, errors, bounded history, cross-tab receipt updates, account switching, logout cleanup, and stale responses.

The backend suite also covers the management notice switches, low-stock thresholds and selected-notice deletion. The frontend tests also cover selected-notice reads and deletes and a failed delete.

Last verified on 3 December 2026: **156 backend tests and 42 frontend tests passed**, both production builds and frontend lint passed. The bell (select mode, mark read, delete with confirmation, Escape, light and dark themes) and the panel's fit at phone widths from 320 to 412 pixels were checked in a headless Edge simulation against a temporary in-memory database, not on a real phone.

Push notifications (lock-screen notices while the site is closed) are built on top of these notices: see [PUSH_NOTIFICATIONS.md](PUSH_NOTIFICATIONS.md).
