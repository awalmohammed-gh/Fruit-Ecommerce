# GreenFarm marketplace · Phase 5 authentication and authorization

Phase 5 builds on the existing customer, admin and delivery-partner sessions. Vendor access is a live grant on a customer identity. Platform operators use the admin cookie and never acquire that role through a customer account or vendor membership. Browser controls reflect the assigned access for usability, while the API authenticates and authorizes every protected operation.

## Platform roles and sessions

The configured GreenFarm admin becomes the **Platform Super Admin**. Existing credentials, the configured admin entry page and the legacy session subject `admin` continue to work. A super admin provisions independent **Platform Admin** accounts in the existing `AdminSettings` collection. A managed account has its own password hash, session subject, explicit permissions and session revision. The API accepts only recognized operational permissions. Provisioning, changing managed administrator access and reviewing that access audit are super-admin operations and cannot be given to a managed account.

Managed administrators use the existing admin sign-in screen. Their initial or reset password must be changed before they can open marketplace operations, including the notification inbox. The existing personal Account section handles that change. Temporary passwords belong in the authenticated provisioning request and should be shared separately with the intended operator. The API returns account metadata and never returns the password or hash. It does not send credential email.

Only the admin cookie can reach admin routes. On each request, the guard checks the account’s active state, stored session, version and idle limit. Permission changes, suspension, reset and explicit revocation advance the managed account’s version, remove its open admin sessions and record an audit event in one transaction. First-password changes issue a replacement session for the same identity. A suspended administrator can no longer sign in, and reactivation requires a fresh sign-in. Existing customer and partner logout, deactivation and password-change hooks keep their own revocation scopes.

| Permission | Backend operations |
| --- | --- |
| `vendors:read`, `vendors:manage` | Read application queue and details. Manage adds provisioning, approval, rejection, suspension, and platform-managed seller memberships. |
| `catalog:read`, `catalog:write` | Read catalogue inventory statistics. Write adds platform listings, product media uploads and listing moderation. |
| `categories:manage` | Manage global product categories. |
| `customers:read`, `customers:write` | Read support records. Write adds customer account status changes. |
| `orders:read`, `orders:write` | Read operational orders. Write adds platform order status changes. |
| `delivery:read`, `delivery:write` | Read driver applications, partners and assignments. Write adds dispatch, activation codes, driver decisions and handovers. |
| `reports:read` | Read marketplace revenue and order-summary aggregates. |
| `marketplace:manage` | Read and edit private storefront configuration, promotions and their media. |
| `notifications:broadcast` | Create marketplace-wide notices. Personal read/dismiss actions remain scoped to each operator. |
| `activity:read` | Read the audit history for a selected vendor. The separate platform administrator access audit is super-admin only. |

The super-admin API accepts `POST /api/admin/administrators` with `email`, `fullName`, `temporaryPassword` and `permissions`. `GET /api/admin/administrators` lists managed accounts, using a cursor. `PATCH /api/admin/administrators/:operatorId` accepts `active`, `permissions`, and a replacement `temporaryPassword` as needed. `POST /api/admin/administrators/:operatorId/revoke-sessions` revokes sessions without changing the password, and `GET /api/admin/administrators/activity` shows recent access changes. These controls use the API, with no separate admin-management screen added in this phase.

## Seller access

The seller URL selects a vendor by slug. The backend resolves that vendor and looks up the authenticated user's active membership for the exact vendor ID. It derives actions from the role and any explicitly restricted permissions. Products, orders, settings, activity and staff queries use the verified ID. IDs and roles in request bodies cannot change the seller context.

Owners have the complete seller workspace, including staff invitations, analytics and order preparation. Existing manager and fulfilment grants keep their earlier defaults. Their new order-write and analytics capabilities must be assigned explicitly where allowed by the role. Catalogue staff can edit listings and inventory. Fulfilment staff can read orders and can receive explicit order-write permission. Staff permissions cannot grant owner-only staff management or any platform capability.

Owners can use `GET /api/vendors/:slug/members`, `POST /api/vendors/:slug/members/invitations` with an existing user's `email`, staff `role` and optional `permissions`, `POST /api/vendors/:slug/members/invitations/cancel` with the `email` of somebody who has not accepted yet, and `PATCH /api/vendors/:slug/members/:memberId` to update active staff permissions or set `status` to `revoked`. Owners cannot grant the owner role or change an ownership record through these routes. The invitation remains inactive for up to seven days. Only the matching signed-in customer can accept it, and the vendor must still be approved. Invitations are visible in the recipient’s seller dashboard through `GET /api/vendors/invitations`; acceptance uses `POST /api/vendors/invitations/:invitationId/accept`. The API acknowledges an invitation request without confirming whether an email is registered. Owners manage grants through the API in this phase.

`PATCH /api/vendors/:slug/orders/:orderId/status` lets authorized staff confirm, pack or cancel an unassigned seller order, according to its current state. Stock restoration, customer notification and the audit event share the order transaction. Dispatch, delivery confirmation and cash collection stay with the appropriate platform or delivery workflow. `GET /api/vendors/:slug/analytics` matches the vendor before aggregating order counts and paid product subtotal. It excludes tax and delivery fees and returns no customer data. The dashboard shows these operations only when the membership grants them.

Suspended vendors retain permission-scoped, read-only history. Membership revocation takes effect on subsequent requests and does not sign the customer out of shopping or other businesses. Seller order writes and invitation acceptance serialize against suspension on the vendor row. Permission changes affect subsequent authorization checks; a request that already passed a membership check can complete.

## Customer and driver boundaries

Customer address, order, cart and account ownership continue to be enforced through the authenticated customer ID. Drivers authenticate independently. Their queries select only assignments owned by their partner account. Customer contact, address and instructions require an active assignment that still matches the current order and partner. Closed histories retain order reference, contents and fulfilment information. They can be searched by order reference, and customer-name search has been removed from closed history to prevent the search results from revealing names. Location writes also require the current assignment, partner and delivery state on the atomic update, so a prior driver cannot update an order after reassignment.

## Verification

Both builds, frontend lint, all 195 backend tests and all 56 frontend tests passed. The backend suite used temporary MongoDB replica sets. New integration tests exercise delegated account provisioning and password rotation, revoked-cookie replay, vendor invitation ownership and revocation, cross-vendor order denial, and read-only history after suspension.

## File-by-file implementation

| File | Contract, data access and security consideration |
| --- | --- |
| [platformPermissions.ts](backend/config/platformPermissions.ts) | Shared allowlist for platform delegation, schema validation and input validation. Super-admin operations are outside the assignable list. |
| [database.ts](backend/config/database.ts) | Ensures administrator email indexes before the first request and registers the new audit collection with database preparation. |
| [AdminSettings.ts](backend/models/AdminSettings.ts) | Extends operator records with a managed marker, explicit grants, version and temporary password state. The marker prevents old preferences rows from becoming sign-in accounts. |
| [PlatformAccessEvent.ts](backend/models/PlatformAccessEvent.ts) | Stores super-admin account actions with actor and operator ID, without credential data. Reads are capped to recent events. |
| [Session.ts](backend/models/Session.ts) | Adds an account-type/subject index for targeted revocation. Existing unique token hashes and expiry remain the validity checks. |
| [auth.ts](backend/middleware/auth.ts) | Resolves independent account types, authenticates configured and managed operators, derives the current profile, and checks live versions and idle periods. |
| [platformAuth.ts](backend/middleware/platformAuth.ts) | Enforces current platform operation grants and the password-rotation prerequisite. A separate guard protects super-admin-only management. |
| [authController.ts](backend/controllers/authController.ts) | Uses the common admin entry and rate limits for both kinds of operator, issuing a session for the verified account and the credential version it authenticated. |
| [adminSettingsController.ts](backend/controllers/adminSettingsController.ts) | Applies personal profile changes and password rotation only to the authenticated operator. Rotation invalidates that operator’s other sessions and returns a refreshed profile. |
| [platformAdministrators.ts](backend/controllers/platformAdministrators.ts) | Validates provisioning and permission changes, hashes temporary passwords, and commits managed-account revocation and audit writes transactionally. |
| [adminRoutes.ts](backend/routes/adminRoutes.ts), [categoryRoutes.ts](backend/routes/categoryRoutes.ts), [productRoutes.ts](backend/routes/productRoutes.ts), [notificationRoutes.ts](backend/routes/notificationRoutes.ts) | Enforce permissions before dispatch to admin controllers, including older admin endpoints under public catalogue routers. Customer and partner notification and review routes retain their own account checks. |
| [uploadController.ts](backend/controllers/uploadController.ts) | Selects the required permission from the actual media destination and checks it before parsing the upload. |
| [notifications.ts](backend/services/notifications.ts) | Keeps the global stock alert threshold tied to the configured-admin settings history. Delegated operator preferences are personal. |
| [vendorAuth.ts](backend/middleware/vendorAuth.ts) | Resolves vendor and membership from the verified user and slug, computes effective actions, and allows only the dedicated history route to read from suspended vendors. |
| [VendorMembership.ts](backend/models/VendorMembership.ts) | Separates prior role defaults from the expanded allowlist and keeps staff restrictions inside the role. Vendor/user uniqueness serves membership lookups. |
| [Vendor.ts](backend/models/Vendor.ts) | Adds a transaction lock for approved-vendor operations that can continue during a sales pause. Suspension and these writes conflict on the same row. |
| [VendorActivity.ts](backend/models/VendorActivity.ts) | Extends the existing vendor audit model for staff invitations and seller order actions without storing customer contact. |
| [vendorRoutes.ts](backend/routes/vendorRoutes.ts) | Adds permission-gated staff, order and analytics endpoints, and entry points for the authenticated invitation recipient. |
| [vendorStaffController.ts](backend/controllers/vendorStaffController.ts) | Invites an eligible account, binds acceptance to the intended user and current vendor, and changes only scoped staff grants. Status and audit changes share transactions. |
| [vendorOrdersController.ts](backend/controllers/vendorOrdersController.ts) | Finds only orders in the authorized vendor scope. Checks early fulfilment transitions, adds seller-filtered aggregates and preserves stock and notification transaction behavior. |
| [vendorController.ts](backend/controllers/vendorController.ts) | Adds a bounded platform vendor audit view with a separate permission. |
| [orderEmails.ts](backend/services/orderEmails.ts), [emailTemplates.ts](backend/services/emailTemplates.ts) | Reuse post-commit order messaging and distinguish a seller cancellation from platform or customer cancellation. |
| [deliveryController.ts](backend/controllers/deliveryController.ts), [delivery.ts](backend/services/delivery.ts) | Recheck active assignment pointers for mutations and recipient projection. Remove closed-history name search and atomically limit location writes to the current partner. |
| [marketplace-authorization.test.ts](backend/tests/marketplace-authorization.test.ts), [orders.test.ts](backend/tests/orders.test.ts) | Cover role boundaries, mandatory password change, revoked cookie replay, invitation ownership, seller isolation, suspension and the changed closed-history privacy contract. |
| [auth.ts](frontend/src/frontApisRoute/auth.ts), [adminSettings.ts](frontend/src/frontApisRoute/adminSettings.ts), [AdminAuthContext.tsx](frontend/src/context/AdminAuthContext.tsx) | Convey current platform permissions to the UI and update the local operator profile after a successful credential rotation. HTTP-only cookies continue to carry the sessions. |
| [AdminRoute.tsx](frontend/src/routes/AdminRoute.tsx), [navigation.ts](frontend/src/pages/admin/lib/navigation.ts), [AdminSidebar.tsx](frontend/src/pages/admin/AdminSidebar.tsx) | Direct operators to assigned areas or the existing password form. Sidebar links reflect permission summaries and do not enforce API access. |
| [AdminSettings.tsx](frontend/src/pages/admin/AdminSettings.tsx), [AccountSettings.tsx](frontend/src/pages/admin/settings/AccountSettings.tsx), [AdminStats.tsx](frontend/src/pages/admin/lib/AdminStats.tsx), [AdminVendors.tsx](frontend/src/pages/admin/AdminVendors.tsx) | Reuse settings, status counts and application review UI. Filter admin requests and actions using the operator profile, and surface first-login rotation using the existing form. |
| [vendors.ts](frontend/src/frontApisRoute/vendors.ts), [SellerDashboard.tsx](frontend/src/pages/seller/SellerDashboard.tsx) | Wire the seller’s invitation acceptance, allowed order transitions and analytics. The scoped React state handles loading, success and error feedback while server guards remain authoritative. |
| [DeliveryDetail.tsx](frontend/src/pages/delivery/DeliveryDetail.tsx), [DeliveryHistory.tsx](frontend/src/pages/delivery/DeliveryHistory.tsx) | Render contact and maps only when the server supplies them for active work, with closed history retaining order and dispatch outcome. |
