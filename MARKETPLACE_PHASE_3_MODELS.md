# GreenFarm marketplace · Phase 3 models and relationships

This phase extends the existing Mongoose models in the shared database. It adds **one collection**, `CustomerOrder`, for a customer checkout that can eventually contain multiple vendor orders. It keeps product stock on `Product`, uses the existing `Order` as the vendor fulfilment record, and keeps the customer, platform-admin, and delivery authentication flows.

```mermaid
erDiagram
    USER o|--o{ VENDOR : "named owner"
    USER ||--o{ VENDOR_MEMBERSHIP : "holds"
    VENDOR ||--o{ VENDOR_MEMBERSHIP : "grants access"
    VENDOR ||--o{ PRODUCT : "lists"
    VENDOR ||--o{ ORDER : "fulfils"
    USER ||--o{ CUSTOMER_ORDER : "checks out"
    USER ||--o{ ORDER : "purchases"
    CUSTOMER_ORDER o|--o{ ORDER : "groups"
    ORDER ||--o{ DELIVERY_ASSIGNMENT : "has attempts"
    DELIVERY_PARTNER ||--o{ DELIVERY_ASSIGNMENT : "receives"
```

## Vendor identity and business data

- **Public profile.** The persisted `Vendor.name` is the business display name. The platform registration API accepts `businessName` or the earlier `name` field. The immutable unique `slug` identifies the profile, while the stable `_id` identifies ownership. Public fields are name, slug, description, HTTPS logo and cover URLs, a city/region label and a descriptive business category. The existing `Category` collection is the product taxonomy. A business category describes a seller and does not create a new taxonomy or restrict which products the seller may list.
- **Account relationship.** The optional `ownerId` references an existing active marketplace `User` and is private. Provisioning an owner creates the corresponding owner membership in the same transaction as the vendor and audit event. Existing vendors and the built-in GreenFarm record may have no named owner. The staff grant endpoint cannot revoke or replace a registry owner. Owner transfer would require an explicit platform policy and workflow.
- **Private registry information.** The embedded `administration` document holds business email, phone, WhatsApp, registration number and country, verification status and review metadata. It is excluded from ordinary queries. The platform-only inspection endpoint explicitly loads it. Contact and registration values are optional, are collected only if supplied, and have no public projection. The schema stores metadata rather than verification files. Document uploads would need a dedicated secure storage and access design.
- **Independent status dimensions.** Existing `status` remains the platform's approval state (`pending`, `approved`, `suspended`). `operationalStatus` records whether an approved vendor is accepting new business (`active` or `paused`). Verification records the result of checking registry information (`unverified`, `verified`, `rejected`). No policy requiring verification for approval was supplied, so the two decisions are separate. A paused seller can still process existing work. An unapproved or suspended seller cannot access its vendor workspace. Created and updated timestamps are maintained by Mongoose.
- **Public boundary.** `GET /api/vendors/:vendorSlug/profile` uses an explicit allowlist and returns a profile only for an approved, active vendor. It excludes the owner, private contacts, verification, administrative fields and internal ID. Vendor discovery and product links to vendor profiles are later UI work.

## Identity and memberships

Customer `User` records are the shared identity for vendor staff. A user can hold distinct grants to multiple vendors. Platform administrators and delivery partners retain their existing account models, cookies, audiences and session behavior. Vendor permissions are evaluated against the current database membership after the customer's session is authenticated. Nothing in a customer JWT grants vendor access by itself.

| Role | Default access |
| --- | --- |
| Owner | Catalogue, order reads, settings, activity, and the reserved invitation permission |
| Manager | Existing workspace access to catalogue, order reads, settings and activity |
| Catalogue staff | Read and edit listings and stock |
| Fulfilment staff | Read only that vendor's operational orders |

An explicit `permissions` array narrows the role. An empty list grants no actions. The unique `(vendorId, userId)` index prevents duplicate grants and serves every private workspace lookup. Membership status supports invited, active and revoked. An invited user does not gain access. Legacy active grants with neither status nor role continue as managers. The compatibility `active` boolean stays in place during transition and authorization rejects invited or revoked status even if that boolean is true.

Invitation details are embedded and excluded from default queries. They reference the inviting `User` and record issue time, expiry and optional acceptance time. This phase models invitations for existing user identities. It sends no invitations, issues no invitation token and exposes no invitation acceptance route. Future email-first invitations for people without accounts can be designed with a token digest and one-time claim handling before that flow is enabled.

## Products and stock

`Product` keeps its immutable vendor reference, globally unique product slug, name, description, public category, price/original price/derived discount, main and gallery images, storage information, stock, rating, and timestamps. Global slugs preserve stable marketplace product URLs. The existing application has no purchasable variant identifier in its cart, order or inventory contracts. A variation or SKU collection would have no safe stock or checkout semantics today.

Independent products begin as draft and pending moderation. Vendor staff can choose draft, published or archived. Platform moderation separately chooses pending, approved or rejected and targets the vendor, listing and reviewed revision. Edits to reviewed content return independent listings to pending. Quantity, price and other non-content adjustments keep the prior decision. New GreenFarm products follow the current published/approved behavior. The public GreenFarm catalogue and its buy/review/SEO paths treat older records without these fields as eligible. Independent listings require explicit published and approved state for scoped quoting and reservation. Independent sellers must also be approved and operating. The live shared storefront still routes listing purchases only for GreenFarm.

Keep `stock` on the listing. The existing transaction conditionally decrements stock using a seller and product predicate, and cancellation restores stock within that seller boundary even when the listing was later archived. There is no stock-by-branch requirement or separate inventory ledger requirement. Ordinary product payloads cannot change ownership or moderation.

## Checkout parent and vendor orders

`CustomerOrder` owns the customer's checkout key, currency, payment method and immutable totals. Its unique `(user, checkoutKey)` index supports retries and its customer/ID index supports bounded history. It does not duplicate child orders as an array or store customer contact details. A platform or customer read will look up authorized children by the indexed parent relationship once grouped checkout is exposed.

The existing `Order` is the child vendor order. Its optional immutable `parentOrderId` points back to `CustomerOrder`, and a partial unique index allows one order per vendor under a parent while preserving legacy orders. The child keeps one vendor, customer reference, line snapshots, delivery address and instructions, tax and fee allocation, cash-collection state, delivery/assignment references, delivery verification, status and fulfilment history. Each child can be delivered, cancelled or fulfilled independently. Grouped order creation requires a transaction, validates the parent customer and payment method, confirms every listing is eligible for the order's vendor, and writes a seller display-name/slug snapshot from the registry. The parent and child expose no new checkout API in Phase 3.

Embedding orders under the parent would put vendor-specific delivery and status writes into the same customer document and require rewriting existing order, delivery, stock and reporting queries. Separate collections reuse those paths and give each vendor a directly indexable boundary. The future checkout service still needs to split the cart, decide fees and pending-order limits, reserve stock, ensure all child totals reconcile with the parent, and commit the full group and its notifications in one transaction. Existing single-vendor checkout keeps its existing idempotency key and no parent record.

## Reviewed relationship and collection decisions

| Resource | Relationship and decision |
| --- | --- |
| `User`, `Session`, `PendingSignup`, `PasswordReset`, `RateLimit` | Customer identity, revocable account sessions, verification/recovery and abuse limits stay platform-managed. These records have no vendor owner. Vendor rights come from `VendorMembership`. |
| `AdminSettings`, `SiteContent` | Global admin preferences and platform publishing settings. The vendor low-stock threshold stays embedded on `Vendor`. This is a one-to-one settings block with no independent write lifecycle requiring a new collection. |
| `Vendor`, `VendorMembership`, `VendorActivity` | Registry and optional owner reference, many-to-many user memberships, and vendor-scoped audit history. New actions fit the existing activity collection. Private verification decisions stay out of vendor activity responses. |
| `Category`, `Product`, `Review` | Categories are global by slug. A vendor owns a Product, while a review joins a customer and a product. Review visibility inherits product visibility. |
| `Cart`, `Address`, `CustomerOrder`, `Order` | A customer owns saved addresses, its cart and checkout parent. Cart lines reference listings, and vendor ownership is resolved from each listing. Vendor orders belong to one seller and one customer, and hold the snapshots needed for fulfilment. |
| Promotions and `Banner` | Platform banners stay global. Listing-level vendor promotions use original price, selling price and computed discount. A separate campaign collection is justified only once campaign targeting or scheduling has a defined requirement beyond platform banners. |
| `Notification`, `NotificationReceipt`, `NotificationCounter` | Existing audience and recipient relationships remain. This phase introduces no vendor feed and makes no change to customer or partner receipts. A future vendor feed must incorporate the member and vendor relationship. |
| `DeliveryPartner`, `DeliveryAssignment` | Delivery partners belong to the platform dispatch operation. Assignments reference the vendor's child Order and assigned partner. Visibility follows that relationship, without a duplicated seller field on assignments. |

## Verification

The backend TypeScript build, all 191 backend tests, and all 56 frontend tests passed. The backend tests used temporary MongoDB replica sets. The new suite verifies public profile privacy, explicit staff permissions, denial of invited users, seller and customer isolation within grouped orders, review revision checks, rollback-sensitive relationship checks, idempotency indexes and historical snapshots.

## File-by-file implementation

| File | Purpose, inputs, outputs and boundary |
| --- | --- |
| [Vendor.ts](backend/models/Vendor.ts) | Defines registry/public fields, private administration, owner reference and separate status values. The unique slug stays the public lookup key. The existing GreenFarm bootstrap remains compatible. |
| [VendorMembership.ts](backend/models/VendorMembership.ts) | Defines roles, allowed permissions, invitation timing and membership status on the existing unique vendor/user grant. Validation prevents a permission array from widening its role and invited status cannot set the legacy active flag. |
| [VendorActivity.ts](backend/models/VendorActivity.ts) | Receives vendor-scoped staff grant, moderation and registry status events. Stores private verification state separately from the vendor activity projection. Reuses the existing vendor/time index. |
| [Product.ts](backend/models/Product.ts) | Adds independent listing publication and moderation to the existing immutable seller and stock schema. Exports the availability predicate for public and purchase paths and keeps legacy fallback limited to GreenFarm. |
| [CustomerOrder.ts](backend/models/CustomerOrder.ts) | Stores a grouped checkout's customer, replay key and totals. Validates money and the total equation and indexes customer history and retry keys. This is the only new collection. |
| [Order.ts](backend/models/Order.ts) | Adds an optional immutable parent reference and seller snapshot. In a checkout transaction, checks the parent, customer, payment and vendor-owned listings before saving a new grouped child. The partial index prevents duplicate seller children. |
| [database.ts](backend/config/database.ts) | Includes `CustomerOrder` in shared connection preparation. Creates additive indexes through existing initialization. This phase runs no production ownership backfill. |
| [vendorAuth.ts](backend/middleware/vendorAuth.ts) | After session and membership checks, attaches permissions from the verified role intersected with its explicit restrictions. Route-level action checks fail closed. |
| [vendorRoutes.ts](backend/routes/vendorRoutes.ts) | Exposes the approved profile projection and wires private catalogue, order, settings and activity operations to precise membership permissions. |
| [vendorController.ts](backend/controllers/vendorController.ts) | Validates profile fields and private registration data, provisions the owner transactionally, manages separate status dimensions and staff grants, and returns separate public, operator and member projections. |
| [adminRoutes.ts](backend/routes/adminRoutes.ts) | Mounts private registry inspection and listing moderation under existing platform-admin authentication and mutation limits. |
| [productController.ts](backend/controllers/productController.ts) | Reuses product validation and ownership predicates. Accepts vendor publication choices, resets moderation after reviewed-content changes, and binds platform moderation to the vendor and reviewed revision. |
| [cartController.ts](backend/controllers/cartController.ts) | Applies eligible listing state when adding or hydrating customer-owned cart lines. Ownership of carts stays customer-scoped. |
| [categoryController.ts](backend/controllers/categoryController.ts) | Counts and selects cover images from eligible listings while taxonomy ownership stays platform-wide. |
| [reviewController.ts](backend/controllers/reviewController.ts) | Resolves only eligible GreenFarm listings for review visibility and keeps purchase eligibility checks. |
| [seoController.ts](backend/controllers/seoController.ts), [seo.ts](backend/services/seo.ts) | Apply the same listing predicate to metadata, public counts, category lists and sitemap entries. |
| [orders.ts](backend/services/orders.ts) | Uses approved/active vendor and eligible listing checks for future seller-scoped quotes and reservations. Restores cancelled stock by ownership even when current publication or seller status changes. |
| [marketplace-models.test.ts](backend/tests/marketplace-models.test.ts) | Exercises public/private profile boundaries, granular grants, invitations, moderation and transactional order relationships against an isolated replica set. |
| This report | Records the schema review, relationship and security boundaries, new collection rationale and deferred product functionality. |
