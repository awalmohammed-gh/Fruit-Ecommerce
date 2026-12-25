# GreenFarm Phase 17 — Security and vendor data protection

A review of the API against the checklist below, and the fixes it led to. Most controls were already in place from
earlier phases (5, 6, 9, 10, 14); this phase closes five gaps. Paths are relative to the workspace root.

## Review by area

| Area | State after this phase | Where |
| --- | --- | --- |
| Cross-vendor data leakage | Every seller query is built from `req.vendorAccess.data`, resolved from the session's active membership, never from the request. Analytics, stats and notices start with the vendor match. | `backend/middleware/vendorAuth.ts`, `backend/config/vendorOwnership.ts` |
| Broken access control, privilege escalation | Separate cookies, signing keys and audiences per account type. Platform routes check named permissions, and a temporary password blocks everything else. Seller roles can only be granted within the role's permission set, and owners can't be changed through staff grants. When GreenFarm staff change a seller's team (`PUT /api/admin/vendors/:vendorId/members/:userId`), the business gets a Seller Center notice and its owner an email, and staff can't give their own account access (security audit GF-06, `services/sellerNotices.ts` tellTeamChange). | `backend/middleware/auth.ts`, `platformAuth.ts`, `backend/controllers/vendorStaffController.ts` |
| IDOR, unauthorized product and order access | Customer orders, receipts, addresses, reviews and notifications are filtered by the session's account. Seller products and orders are filtered by vendor. Partners only see their own assignments. Another account's ID returns the same 404 as a missing one. | controllers throughout |
| JWT | HS256 pinned, issuer and audience checked, 2 KB cap, a 32-character minimum secret, and a per-type key. Every token is tied to a server-side session (`jti` hash), so sign-out, password changes and suspensions take effect immediately. The admin has a 12-hour lifetime and a 30-minute idle timeout. | `backend/middleware/auth.ts` |
| Cookies | `HttpOnly`, `Secure` in production, `SameSite` (`none` refused without HTTPS), `Path=/api`. | `backend/middleware/auth.ts`, `backend/app.ts` |
| CSRF | Every non-GET request needs `X-GreenFarm-Request: true`, which another site can't send without a preflight that CORS refuses. This is on top of the SameSite cookies. | `backend/app.ts` |
| CORS | Exact origins only (wildcards refused at start-up), plus the API's own host. Credentials are only allowed for those origins. | `backend/app.ts` |
| NoSQL injection | Express 5's simple query parser (no `?a[$ne]=` objects). Body values are type-checked before they reach a filter, IDs are validated as ObjectIds, and regex input is escaped. No `$where`, `$function` or `mapReduce`. | `backend/middleware/validate.ts` |
| Input validation, mass assignment | Allowlist validators build every write, and no handler spreads `req.body` into a model. Ratings, prices, totals, stock owners, moderation and status fields are never read from the body. | `backend/middleware/validate.ts`, `validateContent.ts` |
| File uploads | Memory storage only. The declared type and the file's first bytes must agree. Size caps apply. Seller files go to a folder named by the server-resolved vendor ID. Verification documents use Cloudinary `authenticated` storage, with five-minute signed links that are logged when opened. **New:** form field and part limits. | `backend/middleware/multer.ts`, `backend/services/images.ts`, `backend/services/sellerApplication.ts` |
| Brute force | Per-IP limits on every sign-in. Failed sign-ins are locked per account from one address (5) and from everywhere (50). Wrong current-password, delivery-code and pickup-code attempts are locked too. Comparisons are timing-safe, and a dummy bcrypt hash is checked for unknown accounts. | `backend/middleware/rateLimit.ts`, controllers |
| Rate limiting | Counters live in MongoDB, so they're shared across instances. Per-IP limits cover public endpoints and per-account limits cover costly ones. **New:** budgets for everyday account changes. | `backend/config/rateLimits.ts` |
| Sensitive information exposure | Passwords, token versions, delivery codes, reference hashes and private registry fields are `select: false`. Response shapes are allowlisted (`safeUser`, `ownApplication`, `deliveryForPartner`, public catalogue projections). Independent sellers' stock is masked before any filter or sort. 500s return a generic message. | models, `backend/services/publicCatalogue.ts` |
| Fake reviews and sales | A review needs a delivered order of the product, and the seller's own active team can't review the seller's products. Their orders from their own shop count for nothing in the seller score or the home page's Popular row (security audit GF-08). | `backend/controllers/reviewController.ts`, `backend/services/vendorStanding.ts`, `backend/services/homeDiscovery.ts` |
| Vendor business privacy | Public vendor endpoints project only name, slug, description, logo, cover, location, category and verified flag. Contact details, registration, documents, owner and review notes stay private. | `backend/services/publicVendors.ts` |
| Customer data to vendors and partners | Sellers see the customer's first name and delivery area only, and the rider's first name, with the rider's phone only while they have the order. Partners see the recipient's name, phone and address only while the delivery is their current work. **New:** sellers can no longer embed external images that would expose shoppers' IP addresses. | `backend/controllers/vendorOrdersController.ts`, `backend/services/sellerOrder.ts`, `backend/services/delivery.ts` |
| Logs | Structured security events with hashed emails and no bodies or query strings. 500s log location only. **New:** every logged error message is redacted. | `backend/services/securityLog.ts` |
| Audit logging | Seller decisions, listing reviews, access to sellers' private data, application decisions and administrator changes were already logged. **New:** platform operations outside the seller area are logged too, and delivery decisions name the right operator. | `backend/services/auditLog.ts` |
| Notifications, email, background jobs | Notices are scoped to their recipient, and seller notices to vendor and permission. Links must be local paths and can't carry token-like parameters. Emails go out after the transaction commits, links use the configured site address (never `Host`), and SMTP refuses to authenticate without TLS. The unconfirmed-order sweep re-reads each order by ID, owner and status inside its own transaction. | `backend/services/notifications.ts`, `backend/services/orderEmails.ts`, `backend/services/smtp.ts` |
| Generated reports | Seller analytics are vendor-scoped and contain no buyer data. Platform reports need `reports:read`. There are no file exports. | `backend/controllers/vendorOrdersController.ts`, `backend/controllers/adminOrderController.ts` |

## Fixes in this phase

1. **Sellers could load pictures from their own servers.** Listing photos, the gallery, the logo and the cover took any
   http(s) address. The storefront's CSP allows `img-src https:`, so a seller could see the IP address, browser and
   viewing time of every shopper who opened their page. Listings also accepted plain `http:`.
   `validate.sellerImage` now requires HTTPS and, when the store's Cloudinary account is configured (always in
   production), a picture hosted on that account, which is what the seller upload endpoints return. A picture already
   saved on the record may be sent back unchanged, so older listings that link elsewhere can still have their price or
   stock edited. Without Cloudinary (local development) nothing can be uploaded, so any HTTPS address is still accepted.
   Admin-entered pictures are unchanged.
2. **Customer emails could reach the logs.** Mail servers quote the refused recipient in their reply, and the
   background-task logger, the sign-up mailer and the serverless start-up logged `error.message` verbatim. All of them
   now log `safeMessage(error)`. It removes email addresses, credentials in connection strings, JWTs and long token-like
   strings, and keeps at most 200 characters. The SMTP client also drops the server's reply text after the recipient
   and message commands.
3. **No audit trail for platform operations outside the seller area.** The new `PlatformOperation` collection records
   the operator (email and account ID), the action, the subject and any new status for these actions:
   - opening or deactivating a customer;
   - GreenFarm catalogue create, update and delete;
   - category and banner changes, and storefront content saves;
   - delivery partner decisions and activation codes;
   - opening, status changes, no-rider notices, hand-overs and rider assignment on GreenFarm's own orders (seller
     orders already went to `VendorActivity`);
   - delivery rate changes and broadcasts.

   Customers are recorded by account ID only, never by name or contact details. The records appear in the audit log as
   the new "Store operations" kind, under `activity:read`.
   Delivery partner decisions also recorded `approvedBy` and the history entry's `by` as the super admin's email even
   when a delegated admin made them. They now record the signed-in operator.
4. **Everyday writes had no budget.** Addresses, profile, preferences and photo removal, notification read and dismiss,
   a partner's profile and delivery steps, and the admin's own profile and preferences now have per-account limits:
   `accountChange` (120 per 15 minutes), `notificationChange` (300) and `deliveryChange` (120). The limits are per account
   rather than per IP, so shoppers behind one mobile-carrier address don't share a budget.
5. **Upload forms had no field limits.** Multer's defaults allow unlimited text fields of 1 MB each, all buffered in
   memory. Every upload parser now allows one file, five fields of up to 1 KB, and six parts. The upload endpoints read
   nothing else from the form.

Tests: `backend/tests/security-hardening.test.ts` (new) and an added case in `backend/tests/rate-limits.test.ts`.

## Residual risks and follow-ups

- **Existing external images.** Listings, logos and covers saved before this phase keep their external addresses until
  they're edited. A one-off query for `image`/`gallery`/`logo`/`coverImage` values not starting with
  `https://res.cloudinary.com/<cloud>/` shows how many remain. `backend/scripts/moveImagesToCloudinary.ts` already
  moves catalogue pictures and could be extended to seller ones.
- **Image metadata.** Uploads aren't re-encoded, so it hasn't been confirmed whether Cloudinary serves the original EXIF
  data (for example GPS position in a phone photo) for untransformed URLs. Check a delivered seller photo. If the data
  is there, strip it at upload time.
- **Audit writes outside a transaction.** Category, content, banner, customer-status and partner-review handlers save
  first and then write the audit record. If the audit write fails, the change stands and the request returns 500. Order
  and delivery records share the order's transaction.
- **Audit records on GET.** Opening a record writes an audit entry. A cross-site top-level link can trigger such a GET
  with the admin's Lax cookie, which adds a spurious "opened" entry. It exposes nothing.
- **Enumeration.** The delivery partner application says whether an email or phone already has an application, and
  development-mode `/register` (no email verification) says whether an email is registered. Both are limited per IP.
  Production sign-up uses emailed codes and doesn't reveal this.
- **Rollout.** No migration is needed: the `platformoperations` collection and its index are created by
  `prepareDatabase`. Deploy the API and the frontend together so the audit log understands the new kind.
