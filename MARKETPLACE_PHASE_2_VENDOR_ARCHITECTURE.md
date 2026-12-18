# GreenFarm marketplace · Phase 2 vendor architecture

GreenFarm uses one MongoDB application database, shared collections, and the `Vendor` registry. Every independent vendor has one stable MongoDB ID. A readable slug selects the vendor in the workspace URL. A live membership for the authenticated user grants that workspace's permissions. There is one built-in GreenFarm vendor for the original catalogue and orders.

Phase 2 delivers the database boundary and private APIs. GreenFarm's existing storefront and checkout still serve the GreenFarm catalogue. Independent listings can be created and managed through the private API. Public vendor discovery, self-service application screens, vendor dashboards and mixed-vendor checkout belong to later phases. Current sale pricing lives on the vendor-owned listing, inventory analytics are computed from scoped listings, and the vendor stock threshold is stored in the registry document. Those features use their existing data sources without duplicating them into extra collections.

## Request and authorization contracts

| Method and path | Who can call it | Contract |
| --- | --- | --- |
| `POST /api/admin/vendors` | Platform admin | Creates a pending vendor from a name, slug and optional description. The slug is lowercase, unique, immutable, and limited to 60 characters. `greenfarm` is reserved. |
| `PATCH /api/admin/vendors/:vendorId/status` | Platform admin | Sets an independent vendor to approved or suspended and records a status change. The built-in seller is protected. |
| `PUT /api/admin/vendors/:vendorId/members/:userId` | Platform admin | An `active` boolean grants or revokes membership for a marketplace user. Granting requires an active user. The vendor/user pair is unique. Repeating an unchanged operation creates no extra activity event. |
| `GET /api/vendors/:vendorSlug/products`, `/products/stats`, `/products/:id` | Active member of the selected approved vendor | Uses existing product filters, pagination and serializers with a mandatory vendor predicate. Inventory totals apply the same scope before aggregation. |
| `POST /api/vendors/:vendorSlug/products`, `PATCH /api/vendors/:vendorSlug/products/:id` | Active member of the selected approved vendor | Reuses the product validator and assigns ownership from the verified request. Listing changes and their activity events commit together. Product retirement is outside this phase. |
| `GET /api/vendors/:vendorSlug/orders` | Active member of the selected approved vendor | Returns at most 50 orders and an optional `nextCursor`, passed back as `before`. The projection excludes customer identity, address, location and verification codes. Checkout creation and order transitions stay on their existing routes. |
| `GET /api/vendors/:vendorSlug/settings`, `PATCH …/settings` | Active member of the selected approved vendor | Reads or sets the vendor's integer low-stock threshold, from 1 through 100,000. A changed value and its audit event commit together. |
| `GET /api/vendors/:vendorSlug/activity` | Active member of the selected approved vendor | Returns 50 recent event summaries. The private response omits operator identity and member identifiers. |

Vendor routes use the existing customer session for identity, followed by a database-backed membership check. A customer cookie alone grants no workspace access. A platform admin cookie grants the provisioning endpoints. An approved vendor exists independently of its members, and a single user may manage multiple vendors through explicit grants. Every workspace request checks vendor and membership status again, so revocation and suspension affect subsequent requests. A request already authorized and in flight may complete. Public discovery and vendor-session UX can build on this without turning platform admins into vendor actors.

The request path is the only vendor selector these routes read. The product validator accepts listing fields, and the handler sets `vendorId` from the guard. Unknown vendors, inactive vendors and membership failures share a 404 response on private routes. Rate limits count authenticated identities across their vendor workspaces. Private responses keep the API's `no-store` default.

## Collection security boundaries

| Collection or resource | Boundary |
| --- | --- |
| `Vendor` | Global registry and vendor-owned settings in one document. Platform admins manage registry status and membership. Vendor settings endpoints read or change only the selected vendor's threshold. The schema has profile fields for future public presentation. |
| `VendorMembership` | Vendor-owned. One row per vendor/user pair. Platform-admin routes grant or revoke. The workspace guard reads the exact pair and active state. |
| `VendorActivity` | Vendor-owned. Provisioning, membership, settings and listing writes record events in the same transaction. Recent vendor activity queries use `vendorId` and a field allowlist. |
| `Product` and inventory | Vendor-owned. One immutable `vendorId` covers the listing, stock and product sale pricing. Private lookup, updates and stats use this field. Existing public, cart, review, category and SEO routes resolve only GreenFarm inventory. Existing globally unique slugs keep current product URLs unambiguous. |
| `Order` | Vendor-owned plus a customer relationship. Workspace history filters by vendor and exposes operational fields. Customers access their own order by customer ID. GreenFarm operations retain platform-wide order and dispatch access. Stock quote, reservation and restoration filter by the owning vendor. |
| `Review` | A customer/product relationship. Existing public and write routes first resolve a visible product and purchase eligibility. Reviews inherit product visibility. |
| `User`, `PendingSignup`, `PasswordReset` | Global customer identity and registration/recovery state. Existing customer auth and account protections apply. Vendor members receive no customer administration capability. |
| `AdminSettings` | Platform operator settings keyed by configured admin identity. Platform admin access only. |
| `Session` | Relationship to the verified account and token identifier. Workspace authorization adds the live vendor membership check. Delivery and admin cookies retain their own audiences. |
| `RateLimit` | Platform abuse controls keyed by route and account or IP. Workspace writes share an identity quota across vendor scopes. |
| `Category` | Global taxonomy governed by GreenFarm. Public counts and category cover selection follow the enabled catalogue. Platform category deletion still checks usage across vendors. |
| `SiteContent`, `Banner` | Global platform settings and publishing. Platform routes retain control of marketplace branding and promotions. Standalone global campaigns are future resources. |
| `Cart`, `Address` | Customer-owned. Carts and addresses are scoped by the authenticated customer. The cart also checks eligibility of referenced listings. Neither a vendor membership nor an order listing grants access to the customer's cart or address book. |
| `Notification`, `NotificationReceipt`, `NotificationCounter` | Platform-managed delivery with account and audience relationships. Receipt state follows the notice and account. This phase exposes no vendor feed. Vendor-routed notifications will need a vendor recipient policy before the feed is enabled. |
| `DeliveryPartner`, `DeliveryAssignment` | Partners belong to platform delivery. Access to assignments follows partner identity and assignment ownership, and order relationships connect assignments to the seller. Vendor routes grant no dispatch rights or rider-account access. |
| Parent checkout/order record | Proposed customer-owned grouping with references to individual vendor orders. A vendor would use its own order projection. This collection is deferred until mixed-vendor checkout. |
| Vendor promotions and analytics | Current listing discount and inventory aggregates inherit listing ownership. Standalone campaigns and materialized analytics, if introduced, require their own explicit `vendorId` and scoped APIs. |

## Legacy and future dedicated infrastructure

The database entry point seeds a reserved GreenFarm vendor idempotently. New listings and orders carry a vendor ID. The existing GreenFarm path also matches legacy records with missing or null ownership. Independent vendor queries always require exact ownership. Phase 2 performs no backfill and removes no indexes. Before marketplace launch, inspect staged data for missing or invalid owner references, backfill proven legacy records to GreenFarm using an approved migration, validate old URLs and orders, and remove the temporary fallback when all readers and writers are ready. A schema reference by itself does not guarantee referential integrity. Server-controlled writes and scoped queries enforce it. [MongoDB shared collection guidance](https://www.mongodb.com/docs/atlas/build-multi-tenant-arch/) · [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)

The registry already provides a stable lookup key for future placement. A later rollout can use that key to route a large vendor's product, order and activity workloads to dedicated infrastructure while leaving identity and membership in the platform database. Moving one vendor would require fencing writes, reconciling copied records and updating placement before enabling the new connection. Public slug resolution and marketplace discovery would need a platform-level projection or routing entry. Shared transactions such as a future mixed-vendor checkout would also need a cross-database fulfillment strategy before any seller moves. No placement router or cross-cluster transaction abstraction is included in this phase.

## Verification

The backend TypeScript build, 188 backend tests and 56 frontend tests passed. Backend tests used temporary MongoDB replicas. The focused vendor test also checked unique registry and membership indexes before the deferred database preparation ran, ownership validation for new documents, ignored owner overrides, private catalogue isolation, seller-scoped stock restoration, and membership revocation and vendor suspension.

## File-by-file implementation notes

Each row identifies the module contract, the data it handles and its isolation, security or performance role.

| File | Purpose, interactions and data contract |
| --- | --- |
| [vendorOwnership.ts](backend/config/vendorOwnership.ts) | Defines the reserved seller ID and shared schema field for products and orders. Converts a trusted vendor ObjectId into a filter for Mongoose queries or aggregations. Legacy null/missing matching is restricted to GreenFarm. |
| [Vendor.ts](backend/models/Vendor.ts) | Defines the registry and embedded threshold. Receives validated profile and status fields, and returns a stable ObjectId. Its unique slug index supports lookup. The bootstrap only inserts the reserved seller and handles a concurrent insert. |
| [VendorMembership.ts](backend/models/VendorMembership.ts) | Maps a global User to a vendor and active state. The compound unique index supports authorization lookups and prevents duplicate grants. |
| [VendorActivity.ts](backend/models/VendorActivity.ts) | Stores a vendor, an actor identifier, an action and a target/status where applicable. The vendor/time index supports scoped latest-activity reads. Consumers project away sensitive identifiers. |
| [Product.ts](backend/models/Product.ts) | Adds stable owner metadata to a listing and its stock/discount fields. The vendor/createdAt/ID index backs vendor listing queries. The existing slug index continues to protect marketplace links. |
| [Order.ts](backend/models/Order.ts) | Adds an immutable seller ID alongside existing customer and delivery relationships. The vendor/ID index supports bounded workspace history. Existing checkout uniqueness stays customer-scoped. |
| [database.ts](backend/config/database.ts) | Initializes the reserved seller in the same database and prepares indexes for vendor records. Registry slug and membership uniqueness are ready before serving even on a serverless cold start. This adds index checks and one upsert at connection initialization. |
| [vendorAuth.ts](backend/middleware/vendorAuth.ts) | Reads the slug and authenticated user and attaches verified vendor ID and threshold. Validates canonical slugs, checks approval and membership, and fails closed when a handler expects missing scope. |
| [vendorController.ts](backend/controllers/vendorController.ts) | Validates platform registry mutations and returns scoped orders, settings and history to members. Mutation transactions keep activity consistent with changes. Reads use explicit projections and bounded history. |
| [vendorRoutes.ts](backend/routes/vendorRoutes.ts) | Mounts the private workspace under a slug, applying both authentication and authorization before handlers. Reuses scoped product handlers and applies a per-account mutation limit. |
| [adminRoutes.ts](backend/routes/adminRoutes.ts) | Mounts vendor provisioning, status and grant changes behind the platform admin guard, with a mutation quota. Existing platform routes keep their own responsibilities. |
| [app.ts](backend/app.ts) | Registers vendor routes under the standard request, CSRF, private-cache and error middleware. Vendor workspace and platform control paths have separate guards. |
| [productController.ts](backend/controllers/productController.ts) | Reuses price, stock and filter logic for both the existing catalogue and vendor management. Every handler receives the owner from its mount. Reads and counts use the same predicate, stats match first, and private listing writes include an owner condition and transactional audit event. |
| [categoryController.ts](backend/controllers/categoryController.ts) | Restricts visible product counts and cover photos to enabled GreenFarm listings. Categories remain global, and platform checks can still detect references from independent vendors. |
| [cartController.ts](backend/controllers/cartController.ts) | Keeps carts customer-owned and filters product hydration and additions to the enabled catalogue. Direct product IDs cannot add private listings to a cart. |
| [reviewController.ts](backend/controllers/reviewController.ts) | Requires an enabled product before public or customer review access. Rating writes carry the same seller condition. Reviews still use product and customer identities. |
| [orderController.ts](backend/controllers/orderController.ts) | Passes a server-selected owner into the legacy quote and stock services, records it on new orders, and limits legacy checkout replay to that seller. Customer identity and existing order workflows stay in place. |
| [orders.ts](backend/services/orders.ts) | Uses vendor filters on price lookup, stock decrement and stock restoration. The restoration transaction updates only products and the flag in the order's seller scope. Existing GreenFarm low-stock alerts keep their platform recipient. |
| [seoController.ts](backend/controllers/seoController.ts) | Filters sitemap product URLs to the currently enabled catalogue. It continues to serve global robots and manifest data. |
| [seo.ts](backend/services/seo.ts) | Applies the enabled catalogue rule to metadata by ID or slug and product lists embedded in category metadata. Private listings cannot acquire public metadata through those lookups. |
| [moveImagesToCloudinary.ts](backend/scripts/moveImagesToCloudinary.ts) | Keeps the existing operator migration scoped to GreenFarm products and platform categories. Both the backup-restore and forward-write filters enforce the product boundary, and the scan excludes vendor-supplied URLs from server-side downloads. The script was not executed. |
| [vendor-isolation.test.ts](backend/tests/vendor-isolation.test.ts) | Uses a temporary replica set with platform admin and two sellers. Exercises provisioning, role boundaries, required ownership, ownership spoofing, stats, settings, scoped reads, legacy visibility, stock restoration and access revocation. |
| [admin-notifications.test.ts](backend/tests/admin-notifications.test.ts), [cart.test.ts](backend/tests/cart.test.ts), [notifications.test.ts](backend/tests/notifications.test.ts) | Assign the built-in GreenFarm vendor explicitly on direct product fixtures so those fixtures exercise the existing checkout and notification workflows. The tests retain their existing assertions and isolated databases. |
| This report | Documents the architecture, API contracts, rollout boundary, collection ownership and changed-file responsibilities. |
