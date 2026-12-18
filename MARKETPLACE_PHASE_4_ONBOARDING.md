# GreenFarm marketplace · Phase 4 seller onboarding

Customers can enter through **Sell on GreenFarm** in the storefront navigation or footer. They use an existing GreenFarm account or the existing sign-up flow, then return to the application. The short form asks for the business name, URL slug, city or region, business category and business phone. The signed-in account supplies the contact email and owner. Applications start pending.

## Registration and review

1. `POST /api/vendors/apply` requires an authenticated customer and applies a per-account submission limit. The server normalizes the slug, validates the fields and derives the email and owner from the session. Account creation and verification use the existing account flow.
2. The vendor, owner membership, audit event and private platform bell notification commit together. A validation, database or notification failure rolls back the application. A customer account that already exists remains independently usable.
3. The registry checks for prior contact email use, including legacy vendor records. New registrations and platform provisions that supply an email claim a normalized email through a partial unique index. The existing unique slug index protects concurrent registrations. Slug and email collisions return a conflict. Neither claim requires a bulk rewrite of earlier records.
4. Platform staff open **Seller Applications** or follow the bell notification to the relevant application. The private review view shows business contact information. Staff can approve, reject with a reason, reopen or suspend/reinstate, as allowed by the state. An applicant sees status and any decision note in the dashboard. The owner also receives a private in-app notification for transitions on self-service applications.
5. Approval grants workspace access to the existing active owner membership. Completing the public profile requires a description, location and category, with optional HTTPS logo and cover URLs. Profile completion unlocks listing creation. The approved business name stays tied to the reviewed identity. New listings go through the existing publication and moderation checks.

## Lifecycle and fulfilment

| State | Next reviewer action | What the seller can do |
| --- | --- | --- |
| Pending | Approve or reject | Track the application. |
| Rejected | Reopen for another review | See the decision and any reason. |
| Approved with profile incomplete | Suspend | Complete the profile and access permitted workspace reads. |
| Active | Suspend | Manage listings after profile completion and within the member's permissions. Read existing orders. |
| Suspended | Reinstate | View seller-specific order history with an active membership and the order-read permission. |

Active selling is derived from approval, operating status, and profile completion. Earlier platform-provisioned vendors retain their existing readiness rules. The separate operating pause still stops selling for an approved vendor. The public profile and scoped quote use the same eligibility predicate. Product writes, stock reservation and grouped order creation lock the vendor registry row in the transaction, preventing a stale eligibility check from committing after a concurrent suspension. This adds a write per vendor operation and serializes concurrent commerce work for the same vendor. It is a trade-off to measure when enabling live mixed-vendor checkout.

Suspension preserves existing orders and assignments. Platform staff and assigned delivery partners keep their existing fulfilment access. The dedicated seller history endpoint uses membership and vendor scope and omits buyer identity, addresses, location and verification codes. Existing cancellation and stock restoration continue to use order ownership even when a seller stops taking orders.

Independent vendors can save listings and submit them for moderation. Their products remain outside the public GreenFarm catalogue until marketplace discovery is enabled. The existing checkout continues serving GreenFarm listings while the model and stock services enforce eligibility for future vendor orders.

## Routes

| Route | Access and purpose |
| --- | --- |
| `/sell` | Public entry, sign-in and sign-up handoff, authenticated application form. |
| `/seller` and `/seller/:slug` | Customer session, application status and permission-based seller workspace. |
| `/admin/vendors` | Existing platform admin session, application queue and private review detail. The `review` query selects an application from a notification. |
| `POST /api/vendors/apply`, `GET /api/vendors/mine` | Customer session. Creates a pending application or lists the signed-in user's active memberships and their permitted actions. |
| `PATCH /api/vendors/:slug/profile` | Approved vendor and settings-write permission. Updates public fields and marks the profile complete. |
| `GET /api/vendors/:slug/history` | Approved or suspended vendor with an active membership and order-read permission. Orders are paginated by cursor. |
| `GET /api/admin/vendors`, `GET /api/admin/vendors/:id`, `PATCH /api/admin/vendors/:id/status` | Platform role. Paginated queue, private detail and audited review transitions. |

## Verification

The backend and frontend builds, frontend lint, all 193 backend tests and all 56 frontend tests passed. A same-origin HTTP smoke test verified the built application routes and exercised registration, review, profile completion and first listing with synthetic accounts and a temporary MongoDB database. The browser helper failed to start, so the rendered interface was not visually verified.

## File-by-file implementation

| File | Responsibility, inputs, outputs and security or performance considerations |
| --- | --- |
| [Vendor.ts](backend/models/Vendor.ts) | Persists seller registration markers, private email claims, review reasons, profile completion and rejected state. Its additive indexes serve uniqueness and review lookups. The eligibility filter and transaction write coordinate publishing and orders with suspension. |
| [VendorMembership.ts](backend/models/VendorMembership.ts) | Adds the reverse user/vendor index for dashboard discovery. The existing unique vendor/user index continues to enforce one grant per relationship. |
| [VendorActivity.ts](backend/models/VendorActivity.ts) | Records profile completion and rejected lifecycle events on the existing vendor-scoped activity feed. Private contact and review notes remain in the registry. |
| [vendorOnboardingController.ts](backend/controllers/vendorOnboardingController.ts) | Handles applications, membership dashboard discovery, profile edits, and operator queue queries. Uses server identity, input allowlists, transaction-bound notifications and bounded queue results. |
| [vendorController.ts](backend/controllers/vendorController.ts) | Reuses email checks for admin provisioning and enforces lifecycle transitions. Publishes private owner notices within the decision transaction and retains separate public/operator projections. |
| [vendorAuth.ts](backend/middleware/vendorAuth.ts) | Reuses membership role and restriction resolution and provides a dedicated guard for read-only suspended history. Other workspace operations continue to require an approved vendor. |
| [vendorRoutes.ts](backend/routes/vendorRoutes.ts) | Wires public profiles, authenticated application and dashboard discovery, seller profile writes and scoped history. Applies the existing authentication and per-account mutation controls. |
| [adminRoutes.ts](backend/routes/adminRoutes.ts) | Exposes the review queue under the existing platform admin guard. Review detail and status changes reuse the same operator policy and rate limits. |
| [productController.ts](backend/controllers/productController.ts) | Revalidates readiness with a vendor-row write inside the product and audit transaction so pending, inactive or incomplete sellers cannot publish. |
| [orders.ts](backend/services/orders.ts) | Applies the shared vendor eligibility check to quote and transaction-based stock reservation. Cancelled stock restoration keeps its seller-ownership rules. |
| [Order.ts](backend/models/Order.ts) | Acquires the same vendor-row lock during grouped order validation. Fulfilment references and historical snapshots stay on the existing child order. |
| [seoController.ts](backend/controllers/seoController.ts), [seo.ts](backend/services/seo.ts) | Includes the public seller entry in the sitemap and metadata. Marks authenticated seller dashboard pages private in metadata and robots rules. |
| [vendor-onboarding.test.ts](backend/tests/vendor-onboarding.test.ts) | Uses an isolated MongoDB replica set and authenticated roles to exercise transactional rollback, concurrent email claims, conflict handling, admin review, profile gating, suspension and continuing order access. |
| [vendors.ts](frontend/src/frontApisRoute/vendors.ts) | Defines app, profile, review, listing and order DTOs and sends requests through the existing cookie-aware client. The APIs still authorize and validate each operation. |
| [App.tsx](frontend/src/App.tsx) | Lazy-loads the public seller entry and mounts the dashboard and review queue under existing customer and admin route guards. |
| [navConfig.ts](frontend/src/components/navbar/navConfig.ts), [Footer.tsx](frontend/src/layout/Footer.tsx) | Add storefront entry points using existing navigation and branding. The footer also links directly to the seller dashboard. |
| [navigation.ts](frontend/src/pages/admin/lib/navigation.ts) | Adds Seller Applications to the admin navigation and breadcrumb configuration. |
| [routes.ts](frontend/src/pwa/routes.ts) | Suppresses install and update prompts while the seller is applying, editing a profile or reviewing an application. Private API requests retain existing network/cache rules. |
| [SellerApplication.tsx](frontend/src/pages/SellerApplication.tsx) | Public page using the customer auth hook, router handoff, controlled slug suggestion and a short business form. Handles session loading, validation failure and successful navigation, and carries no separate credentials. |
| [SellerDashboard.tsx](frontend/src/pages/seller/SellerDashboard.tsx) | Customer-only dashboard that queries grants and status, shows allowed children for the selected business, and scopes local state by account and business. Provides empty, error and loading states for applications, listings and order history. |
| [SellerForms.tsx](frontend/src/pages/seller/SellerForms.tsx) | Reusable labeled input and submission state, plus feature-specific profile and listing forms receiving a seller/slug and refresh callback. Loads the existing category taxonomy, reports validation errors, and calls the scoped API. |
| [AdminVendors.tsx](frontend/src/pages/admin/AdminVendors.tsx) | Reuses admin panels and resource loading for the queue. URL parameters select filter, pagination and review ID. The detail component handles loading, decisions, feedback and private contact display under the admin route. |
| This report | Documents the implementation, operational policies, security boundaries and file responsibilities. |
