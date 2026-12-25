# GreenFarm Phase 10 — Marketplace moderation and curation

Phase 10 gives GreenFarm's team the tools to run the marketplace. They decide which sellers' listings go live, act on shopper reports, choose what shoppers see first, and run promotions. Every decision is recorded with the admin who made it, when, and the reason.

The phase was built in six steps. Each step was tested, checked in a browser against a temporary in-memory database, and merged separately:

| Step | What | Merged |
| --- | --- | --- |
| 1 | Listing moderation rules and the trusted-seller switch | #11 |
| 2 | The admin Vendors Products page and review queue | #13 |
| 3 | Shopper reports on seller listings | #14 |
| 4 | Featured products and sellers (featured products removed 2026-12-22, see [HOME_REDESIGN.md](HOME_REDESIGN.md)) | #16 |
| 5 | Marketplace promotion campaigns | #21 |
| 6 | The moderation log and this document | this change |

Three decisions were made at the start. Each took the recommended option:

- **Publishing:** listings are reviewed first, and the trusted-seller switch lets proven sellers skip review.
- **Promotions:** campaigns are built on sellers' own discounts.
- **Reporting:** only signed-in customers can report a listing.

Admins renaming a business or editing its details was left out of scope.

## What changed

### For sellers

- **Review before publishing.** New listings and edits to what shoppers read (name, description, photos, category) go to review. Price and stock changes never need review. A **trusted** seller's listings go live straight away, except a change that would lower GreenFarm's percentage ([COMMISSION_RULES.md](COMMISSION_RULES.md)).
- **Rejections and removals carry a reason.** The seller sees the reason on the listing, in a notice and in their activity feed. A listing GreenFarm **took down** can't be edited or republished by the seller; it can only be archived. Only GreenFarm can reinstate it.
- **Categories.** Sellers must use one of the store's existing categories.
- **Promotions.** When a GreenFarm campaign includes one of their listings, the seller gets a notice and an activity line naming the campaign and its dates. The notice says nothing about the listing was changed.
- **Reports stay private.** Sellers never see shopper reports. They only learn of one through GreenFarm's own decision.

### For shoppers

- **Report a listing.** A "Report this listing" link on independent sellers' product pages, for signed-in customers. It takes a reason and an optional note ("Other" needs a note). There is one open report per shopper per listing, and 10 reports an hour per account.
- **Featured products** appeared as a shelf on the home page until 2026-12-22, when they were replaced by paid Product Boosts ([HOME_REDESIGN.md](HOME_REDESIGN.md)). **Featured sellers** lead the home page's vendor cards and the top of the vendor directory.
- **Promotions.** Running campaigns appear under the home page categories and at the top of the deals page. Each campaign has its own page at `/promotions/:slug`, showing listings at the prices their sellers set.

### For admins

| Page | Path | Permission | What it does |
| --- | --- | --- | --- |
| Vendors Products | `/admin/marketplace/products` | `catalog:read` (decisions need `catalog:write`) | Every independent seller's listings. Tabs: in review, reported, live, rejected, removed, and so on. Each listing shows its history and open reports. Admins approve, reject, take down or reinstate with a reason, or dismiss reports. The sidebar badge counts listings that need a look. |
| Seller Applications | `/admin/vendors` | `vendors:manage` | Adds the **trusted seller** switch, which needs a reason. |
| Featured | `/admin/marketplace/featured` | `marketplace:manage` | Ordered lists of up to 8 products and 6 sellers, chosen from what the store shows. |
| Promotions | `/admin/marketplace/promotions` | `marketplace:manage` | Redesigned 2026-12-25. The list has a figure per state, search, filters (status, placement, dates, order), pages and a preview. A campaign is made in four steps: details (name, address, internal note, placement), discounted products (picked, or a category with a minimum discount), banner and schedule, and publish and track (results, participating sellers, history). |
| Moderation Log | `/admin/marketplace/moderation-log` | `activity:read` | Every decision about sellers, listings, shopper reports and promotions, newest first. Filters by kind and by seller, with "Show older decisions" paging. |

## Design decisions and trade-offs

- **Admins never edit a seller's listing.** Moderation changes only a listing's review state and its stated reason. Featuring and promotions store IDs and rules, never prices. This follows the rule that admins must not silently change seller prices or business details.
- **Promotions use existing discounts only.** A listing qualifies only while it has its own discount (`originalPrice` above `price`) and is live and in stock. When it no longer qualifies, it drops out of the campaign by itself. Discounts paid for by GreenFarm would need fees and payouts first.
- **Placement.** A campaign's banner shows on the home page, the deals page or both (`placements`). A campaign saved before this existed has none stored and shows on both. Its own page works for anyone with the link while it runs.
- **The internal note** is for staff only. The public routes never return it.
- **What is counted.** The campaign itself keeps three totals (`counts`): banners seen (half on the screen for a second), banners opened, and products opened from its page. A page counts each thing once per visit. Only running campaigns count, known robots are ignored, and nothing about the shopper is stored. Counting doesn't change `updatedAt`, so it never disturbs an admin's save. The figures are a guide, not a bill: they come from shoppers' browsers.
- **Hidden items keep their place.** A featured or campaign item whose listing is hidden (taken down, paused seller, sold out) stays on the admin's list, marked as hidden, and returns when it becomes public again. A newly added item must be public at the moment it is added.
- **Published campaigns stay on record.** A draft can be deleted. A published campaign can be edited until it ends and can be ended early, but it can't be deleted or turned back into a draft. A published campaign's address can't change, because shoppers may already have the link.
- **The moderation log is assembled, not stored.** Every decision already writes its own record:
  - seller and listing decisions and promotion inclusions write `VendorActivity`;
  - report dismissals update `ListingReport`;
  - campaign changes go into the campaign's `history`.

  The log reads all three, so it can't drift out of step with them and has no separate copy to tamper with. Paging uses the time of the oldest entry shown. Every entry that shares the boundary time stays on the same page, so the next page never skips one.
- **What the log leaves out:**
  - Featured lists keep only their latest save (who saved and when, shown on the Featured page), not a full history.
  - Reports closed by a takedown appear as that listing decision, not as a separate entry.
  - Seller status decisions made before step 6 have no reason or operator account ID in the log; from step 6 on, both are recorded.
- **Concurrent edits:** featured lists, campaigns and listing reviews all check the version the admin loaded. A stale save returns 409 instead of overwriting another admin's change.

## API

| Method and path | Access | Purpose |
| --- | --- | --- |
| `PATCH /api/admin/vendors/:vendorId/products/:id/moderation` | `catalog:write` | Approve, reject, take down or reinstate a listing. Needs `updatedAt`, and a reason for reject and take down. |
| `PATCH /api/admin/vendors/:vendorId/trust` | `vendors:manage` | Set or clear the trusted-seller flag, with a reason. |
| `GET /api/admin/marketplace/products` (`/summary`, `/:id`) | `catalog:read` | The Vendors Products list, its counts and one listing with its history. |
| `GET /api/admin/marketplace/products/:id/reports` | `catalog:read` | A listing's reports. Reasons and notes only; the reporter is never shown. |
| `POST /api/admin/marketplace/products/:id/reports/dismiss` | `catalog:write` | Close a listing's open reports, with an optional note. |
| `POST /api/products/:id/reports` | Signed-in customer | Report a listing. Rate limited. |
| `GET`/`PUT /api/admin/marketplace/featured` | `marketplace:manage` | Read and save the featured lists. |
| `GET /api/content/featured/sellers` (`/products` removed 2026-12-22) | Public | The featured items shoppers may see. |
| `GET`/`POST /api/admin/marketplace/promotions`, `GET`/`PATCH`/`DELETE …/:id`, `POST …/:id/publish`, `POST …/:id/end` | `marketplace:manage` | Manage campaigns. Changes are rate limited and version checked. |
| `GET /api/content/promotions` (`?place=home` or `deals`), `/promotions/:slug` | Public | Running campaigns, and one campaign's listings. |
| `POST /api/content/promotions/:slug/count` | Public | Adds to a running campaign's totals. Rate limited, and always answers 204 to a well-formed request. |
| `GET /api/admin/marketplace/moderation-log?kind=&seller=&before=` | `activity:read` | The moderation log, one page at a time. |

## Data changes

All changes are additive. No existing record was rewritten.

- **Product:**
  - `moderationStatus` gains `removed`;
  - new `moderationNote`, the reason a seller sees.
- **Vendor:** new `trustedSeller`.
- **New collections:**
  - `listingreports`: one per report;
  - `promotioncampaigns`: campaigns and their history.
- **`SiteContent.featured`:** the featured product and seller IDs, and who saved them last.
- **`VendorActivity`:**
  - new actions `trust-changed`, `promotion-included` and `promotion-removed`;
  - new optional `reason` and `trusted` fields; `product-moderated` events (from Phase 6) now carry the reason;
  - from step 6, `status-changed` also records the operator's account ID and the stated reason.
- **New notice type:** `vendor-promotion`. Listing decisions use Phase 9's existing `vendor-listing` notice.
- **New indexes:**
  - on `listingreports` and `promotioncampaigns`;
  - `VendorActivity { action, createdAt }` and `ListingReport { status, resolvedAt }`, for the moderation log.

## Security boundary

- **The server checks every permission.** The admin pages only hide what an operator can't use.
- **Request IDs are never trusted.** A seller, product or category ID in a request is looked up in the database before it is used. A listing's owner always comes from the database.
- **Reporters stay anonymous.** Their identity is stored only to stop duplicate reports. It is never sent to sellers, admin pages or the moderation log.
- **Public reads show only what the store already shows.** That means published, approved listings from open sellers, with public fields only.
- **Sellers see only their own business.** Notices and activity entries about a decision go to that business alone.

## Verification

- **Backend:** `marketplace-moderation`, `marketplace-listings-admin`, `marketplace-reports`, `marketplace-featured`, `marketplace-promotions` and `moderation-log` tests, run against an in-memory MongoDB replica set. The full backend suite passes (222 tests), and `tsc` is clean.
- **Frontend:** `tsc`, `eslint` and the pure-module tests (78) pass. The tests cover the promotion form helpers and the moderation log wording.
- **Browser:** each step was checked against a temporary in-memory server in headless Edge, on desktop and phone widths.

## Not in this phase

- Admins renaming a business or correcting its details.
- Discounts paid for by GreenFarm, which need fees and payouts.
- A full history of featured-list saves.
- Notifying sellers when a listing starts qualifying for a running category campaign without any admin change. The listing appears on the campaign page automatically, and its seller is told the next time the campaign is saved.
