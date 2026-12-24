# GreenFarm Phase 9 — Seller dashboard

Sellers now have a full workspace at `/seller/:vendorSlug`, built from the admin dashboard's components and styles so both workspaces look and behave alike. A member sees only the pages their role allows, and every page works only with their own business's data. `/seller` stays the business picker and the invitation inbox. With one business and no invitations, it goes straight to that business's overview.

Phase 9 was built in five steps, each tested, browser-checked and committed separately:

1. Workspace layout and overview
2. Products and inventory
3. Orders
4. Analytics, promotions, business profile and settings
5. Notifications

## What changed for sellers

| Page | Path | Who sees it | What it does |
| --- | --- | --- | --- |
| Overview | `overview` | Every member | Status notice, product, order and gross-sales figures, listing and order breakdowns that link to filtered pages, recent orders and recent activity. Each section appears only with its permission. |
| Notifications | `notifications` | Every member | New, cancelled and delivered orders, stock running low or out, and GreenFarm's listing review decisions, with a sidebar unread badge. |
| Products | `products` | `catalog:read` | Tabs for live, draft, in review, rejected and archived listings; search, category and stock filters kept in the URL; actions to update stock, set a discount, publish or move to drafts, and archive or restore. |
| Add product / edit | `products/new`, `products/:id` | `catalog:write` to edit | One form with basic details, photo upload, pricing and stock. New listings are saved as a draft or published for review. Read-only without permission or when archived. |
| Inventory | `inventory` | `catalog:read` | Stock figures and every listing, lowest stock first, with a quick "Update stock". |
| Promotions | `promotions` | `catalog:write` | The seller's discounted products, with actions to start, change or end a discount. |
| Orders | `orders` | `orders:read` | Stage tabs (needs action, in progress, completed, cancelled), confirm, pack and cancel actions (`orders:write`), and cursor paging. |
| Order view | `orders/:orderId` | `orders:read` | Progress with the time of each step and what to do next, the seller's own items with what is left of each, the rider, a timeline, the customer's first name and delivery area, and a packing sheet to print. With `earnings:read` also how the sale is shared and where the seller's part is now. |
| Sales & analytics | `analytics` | `analytics:read` | Gross sales, orders, average order and cancellations for 7, 30 or 90 days, a sales chart (weekly for 90 days), best sellers and all-time totals. |
| Business profile | `profile` | `settings:write` | Description, location, category, and logo and cover uploads. The approved name is shown but locked. |
| Settings | `settings` | `settings:read` or `members:invite` | The low-stock level and, for owners, the team: names, roles and access, invitations, role changes and removing access. |

Business status also decides what opens:

- **Pending or rejected:** the overview only.
- **Suspended:** the overview, notifications and order history. Their APIs still answer for a suspended business.
- **Approved:** everything the member's permissions allow.

Addresses typed by hand for a page the member can't open show "This page isn't available" with the reason.

## Design decisions and trade-offs

These decisions were agreed before work started:

- **"Delete" archives** (`publicationStatus: 'archived'`). The listing leaves the store, past orders keep their link to it, and the seller can restore it as a draft. Archived listings are left out of lists and stock figures unless the Archived tab is open.
- **Sellers see only the customer's first name and delivery area** (city, region), or nothing for pickup. GreenFarm riders deliver, so sellers never need the customer's phone number, email, street address, delivery code or staff notes. Of the rider they see the first name (agreed 2026-12-24), and a phone number only while that rider has the order and only with `orders:write`.
- **Seller notifications are a separate feed**, not the customer bell. Notices belong to a business, and each one is shown to the members whose permissions cover it.
- **Sellers upload images to Cloudinary** with the same file checks as the admin uploads, plus a per-account rate limit (40 an hour). Files go to `greenfarm/vendors/<vendorId>/products` or `/profile`.
- **The business name stays locked** after approval (the server answers 409 to a change).
- **"Promotions" means discounts on the seller's own products** (an original price above the selling price). There are no coupons or platform-funded promotions.

These decisions were made during the work:

- **Gross sales are labelled as such everywhere.** The overview and analytics say "Before fees, not a payout". GreenFarm has no payout or fee feature yet, as the brief requires.
- **"In review" means published and pending.** Drafts are pending too, but they wait on the seller, not GreenFarm.
- **Price and stock changes skip review.** Changing what shoppers read (name, description, photos, category, unit, storage, organic label, SEO text) sends a listing back to review. This rule is in the server; the form explains it.
- **Team invitations stay hidden until accepted.** The server never says whether an email has a GreenFarm account. Listing pending invitations would reveal exactly that.
- **New roles get the role's full rights.** Inviting or changing a role sends that role's whole permission list, so a manager can see sales and update orders, and fulfilment staff can update orders, as the role descriptions say. Grants made before Phase 9 have no list and keep the narrower server defaults. The Settings page shows what each member can actually do.
- **A seller's own order changes don't notify their team.** The customer is still told. Only changes made elsewhere reach the team: a customer cancelling, or GreenFarm cancelling or delivering.
- **Read state is per person.** One member reading a notice doesn't clear it for the rest of the team.
- **Admin components are reused, not copied.** Several gained small optional props:
  - StockModal and PricingModal: a `save` call.
  - ImageField: an `upload` call.
  - RevenueChart: `labelEvery`, for 30-day series.
  - DataTable: works outside the admin preferences provider.

  The admin pages behave exactly as before.

## API changes

All workspace routes are under `/api/vendors/:vendorSlug` and require a signed-in account with an active membership. The business and the permissions come from that membership, never from the request.

| Endpoint | Change |
| --- | --- |
| `GET /overview` | New. Any active member. Product counts, order counts, gross sales, recent orders and activity. A section is `null` without its permission. |
| `GET /products?listing=` | New `listing` filter: `live`, `draft`, `review`, `rejected` or `archived`. Without it, archived listings are left out (also in `/products/stats`). Unknown values give 400. |
| `DELETE /products/:id` | New. Archives the listing (`catalog:write`, selling). |
| `POST /uploads/product-image`, `POST /uploads/profile-image` | New. Image uploads (`catalog:write` and `settings:write`), rate-limited, Cloudinary folder per business. 503 when Cloudinary isn't configured. |
| `GET /history?stage=`, `GET /orders?stage=` | New `stage` filter: `needs-action`, `in-progress`, `completed` or `cancelled`. Rows include `deliveryStatus`. |
| `GET /history/:orderId` | New. One order, with the privacy rules above (`orders:read`, works while suspended). |
| `GET /analytics?days=` | `days` is 7, 30 (the default) or 90. Adds `period` (orders, cancelled, gross sales, average order), a zero-filled `daily` series and the five best sellers. Other values give 400. |
| `GET /members` | Each member now includes `name` and `email`. |
| `GET /notifications?before=` | New. The member's notices, newest first, 20 at a time, with the unread count. |
| `GET /notifications/unread-count`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all` | New. The badge and read state, for the member only. |

Database changes, all additive, with no migration needed:

- `Notification` gains the `vendor` audience, with `vendorId` and `permission` fields and a partial index `{ vendorId, sequence }` that covers vendor notices only.
- `VendorActivity` gains the `product-archived` action.

## Security boundary

- **The vendor is never taken from the request.** `vendorAuth` resolves it from the signed-in user's active membership. Every query goes through `vendorData(vendorId).where(...)`, which applies the vendor last, so a filter can't override it. Another seller's listing, order, member or notice answers 404.
- **Permissions are checked on the server for every route.** The sidebar and page gates only decide what to show. The overview leaves out sections the member can't read.
- **Order data is filtered on the server.** Order views and notices never contain customer contact details, addresses, delivery codes or internal notes. The tests check this directly.
- **Notification isolation:**
  - `vendorFeed` matches only `vendor` notices for the member's business, and only those needing no permission or one the member holds.
  - The customer, rider and admin feeds never match the `vendor` audience.
  - The model refuses a vendor notice without a business, and a business on any other notice.
- **Uploads are checked before they reach Cloudinary.** The rate limit counts each attempt before the file is read. The file is then checked (type sniffing, size) before the Cloudinary configuration. The folder name comes from the resolved vendor ID.

## File documentation

Paths are relative to the repository root.

### Backend

| File | Responsibility and data flow | Isolation, security and performance |
| --- | --- | --- |
| `backend/controllers/vendorOverviewController.ts` | New. The overview figures, recent orders and activity. | Each section checks its permission; all counts are vendor-scoped aggregations. |
| `backend/controllers/vendorOrdersController.ts` | Order detail, the period analytics, and seller status changes, which no longer notify the seller's own team. | Detail returns allowlisted fields only. Analytics matches the vendor first in every pipeline. |
| `backend/controllers/vendorController.ts` | Order list `stage` filter. | Vendor-scoped query. |
| `backend/controllers/vendorStaffController.ts` | The members list includes name and email. | Reads users only by the IDs on this business's memberships. |
| `backend/controllers/productController.ts` | Listing filters, archive, and a seller notice for moderation decisions. | Archive refuses GreenFarm listings. Notice sent in the review transaction. |
| `backend/controllers/uploadController.ts` | `vendorImage(kind)` seller uploads. | File checked before configuration; folder from the resolved vendor. |
| `backend/controllers/vendorNotificationsController.ts` | New. Seller feed, unread count, read and read-all. | Business and permissions from `req.vendorAccess`; per-person receipts. |
| `backend/services/notifications.ts` | `vendorFeed`, `notifyVendor`, `notifyVendorOrder` and `notifyVendorStock`. `notifyOrder` tells the seller's team unless the seller made the change. | Nothing is sent for GreenFarm's own store. Links are built from the business's slug. |
| `backend/services/orders.ts` | Stock reservation tells an independent seller's team when a listing crosses its low-stock level or sells out. | Uses the business's own level; only the crossing order sends a notice. |
| `backend/models/Notification.ts` | `vendor` audience, `vendorId`, `permission`, partial index. | Validation keeps audiences apart. |
| `backend/models/VendorActivity.ts` | `product-archived` action. | |
| `backend/middleware/vendorAuth.ts` | `permission` may be `null` (any active member). | Fails closed without a membership. |
| `backend/routes/vendorRoutes.ts` | The new routes above. | Each route names its permission and mode. |
| `backend/config/rateLimits.ts` | `vendorUpload` limit. | |
| `backend/tests/vendor-dashboard.test.ts` | New. Overview counts and permissions, listing filters and archive isolation, upload permissions, order stages and detail privacy, analytics periods, and team names. | Cross-vendor 404s, suspended access, and the 401/403 cases. |
| `backend/tests/vendor-notifications.test.ts` | New. Moderation, order, cancellation and stock notices. Checks permission filtering, cross-business isolation, the customer bell, per-person read state, a suspended business, and the model rules. | Also checks that order notices carry no customer details. |

### Frontend

| File | Responsibility and data flow | Isolation, security and performance |
| --- | --- | --- |
| `frontend/src/pages/seller/SellerLayout.tsx` (+ `.module.css`) | Workspace shell: sidebar, header, page gate, unread badge (refreshed every minute while visible). | The slug only selects one of the user's own memberships. |
| `frontend/src/pages/seller/lib/navigation.ts` | Pages, required permissions (one or any of several), status rules, page lookup, readiness. | Display rules only; tested under Node. |
| `frontend/src/pages/seller/lib/SellerWorkspace.tsx` | Context (business, reload, path, unread) and `SellerGate`. | Grants nothing. |
| `frontend/src/pages/seller/lib/{activity,listings,orders,analytics,team}.ts` | Activity wording, listing states, order actions and progress, chart bars, role descriptions and access summaries. | Pure helpers; tested under Node. |
| `frontend/src/pages/seller/SellerOverview.tsx` | Overview page. | |
| `frontend/src/pages/seller/SellerProducts.tsx`, `SellerProductForm.tsx`, `SellerInventory.tsx` | Listings, the listing form and inventory. | Edits hidden without `catalog:write` or when the business can't sell. |
| `frontend/src/pages/seller/SellerPromotions.tsx` | Discounts. | |
| `frontend/src/pages/seller/SellerOrders.tsx`, `SellerOrderDetail.tsx`, `SellerOrderActions.tsx` | Orders, order view and fulfilment actions. | Actions hidden without `orders:write`. |
| `frontend/src/pages/seller/SellerAnalytics.tsx` | Sales and analytics. | |
| `frontend/src/pages/seller/SellerBusinessProfile.tsx` | Business profile. | Name read-only. |
| `frontend/src/pages/seller/SellerSettings.tsx` | Low-stock level and team. | |
| `frontend/src/pages/seller/SellerNotifications.tsx` | Notification feed. | Follows links only inside this workspace. |
| `frontend/src/pages/seller/SellerDashboard.tsx` | Now only the business picker and invitations. | |
| `frontend/src/pages/seller/SellerForms.tsx` | Only the shared field and button styles remain. Its listing and profile forms were replaced by the pages above. | |
| `frontend/src/frontApisRoute/vendors.ts` | Seller API types and calls for every endpoint above. | |
| `frontend/src/App.tsx` | Workspace routes, lazily loaded, outside the store layout. | Inside `CustomerRoute`. |
| `frontend/src/components/admin/DataTable.tsx`, `RevenueChart.tsx` (+ `.module.css`), `frontend/src/context/AdminPreferencesContext.tsx`, `frontend/src/pages/admin/components/StockModal.tsx`, `PricingModal.tsx`, `frontend/src/pages/admin/settings/ImageField.tsx` | The small optional additions listed above. | Admin behaviour unchanged. |
| `frontend/src/components/partners/PartnerInvite.tsx` | Hidden on seller pages. | |
| `frontend/tests/seller-navigation.test.ts` | New. Navigation and status rules, page lookup, readiness, listing states, order actions and progress, chart bars, team access. | |

## Verification

Automated checks:

- **Backend:** type-check clean; 203 of 203 tests pass.
- **Frontend:** type-check and lint clean; 65 of 65 tests pass.

Browser check on an in-memory database with made-up sellers (headless Edge, desktop and phone widths), every step, no console errors. It covered:

- The pending business (overview only) and the catalogue-only member (orders and settings gated).
- Adding, publishing and archiving listings, stock and discount changes.
- Confirming and cancelling orders, and the order view's privacy.
- Analytics periods; the threshold change reaching the inventory page.
- Inviting a teammate (the invitation reached them) and changing a role.
- The notification badge; opening a notice to its order; mark all as read; a catalogue member not seeing order notices.

## Not in this phase

- **Checkout for independent sellers.** Order placement still creates GreenFarm orders only. The seller order pages, analytics and the new-order, cancellation and stock notices are ready, and are exercised by the tests, for when multi-vendor checkout is built.
- **Payouts, fees and settled earnings.** Not built; the dashboard shows gross sales only.
- **Website customisation or templates.** Excluded by the brief.
- **Phase 7 gaps:** featured items, recommendations, contact opt-in and the benefits strip still wait on decisions.
