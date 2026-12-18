# GreenFarm Phase 8 — Public vendor discovery and profiles

Phase 7 added the vendor directory (`/vendors`) and seller profiles (`/vendors/:vendorSlug`). This phase completes them against the Phase 8 specification. Directory cards now show each seller's description, a few product previews and a "View vendor" action. Profiles show verification and membership details, the seller's categories, and search, sort and stock filters for the seller's products. Both pages stay inside the normal GreenFarm layout. Products open GreenFarm product pages and go into GreenFarm's cart, so a seller profile is never a separate shop.

## What changed for customers

- **Directory cards:** logo, business name with the verified badge, business category, location, a two-line description, up to three in-stock product photos (each linking to its product page) and a "View vendor" link. The home page's "Meet our newest sellers" section uses the same card.
- **Profile header:** cover image, logo, name, category, location and description, followed by trust details. GreenFarm's own store says so ("GreenFarm's own store. Products are sold and delivered by GreenFarm."). An independent seller shows "Verified by GreenFarm" when an administrator has verified it, and "Selling on GreenFarm since <month year>". An unverified seller simply has no verification line, never a negative label.
- **Shopping within a profile:** category chips with listing counts (shown when the seller lists in more than one category), a search box, a sort menu (newest, top rated, price both ways, biggest discount), an "In stock only" switch, "Clear filters", and "More filters", which opens the full catalogue already narrowed to this seller for price and rating filters. Filters and the page number live in the URL, pagination keeps them, and an empty result says that nothing matches and offers to clear the filters.

## Design decisions and trade-offs

- **Product previews: one small query per seller, run in parallel.** Each preview query uses the existing `{ vendorId, createdAt }` index and stops after three rows, so its cost doesn't grow with the size of the seller's catalogue. A single aggregation over all sellers on a page would make one database round trip, but it would have to read every product of every seller on the page before keeping three of each. A directory page has at most 24 sellers and the home page 4, so the parallel queries stay cheap.
- **Previews show in-stock listings only, newest first.** A sold-out photo is a poor advert for a seller. Category counts on the profile, however, include out-of-stock listings, because they are still public and appear in the seller's product list.
- **Categories come with the profile, not from a separate endpoint.** The profile page needs both, so one request and one seller lookup serve them. `publicVendorProfile()` keeps its old signature for the SEO service.
- **The seller always comes from the route.** The profile's product query is built by `vendorListingQuery()`, which overrides any `vendor` or `location` in the URL. A crafted link such as `/vendors/a?vendor=b` therefore can't show seller B's products under seller A's name.
- **The directory card is an `<article>`, not one large link.** It now holds several links (the profile and each preview), and links can't be nested.
- **Public contact details are not shown.** The specification says "where permitted", and sellers currently have no way to choose to publish contact details. Contact data stays in the private administration record. A seller opt-in is a decision left for later (see the Phase 7 questions).

## API changes

| Endpoint | Change |
| --- | --- |
| `GET /api/vendors` | Each vendor gains `official` (true only for GreenFarm's own store) and `products`: up to three in-stock previews with `_id`, `name`, `slug` and `image` only. |
| `GET /api/vendors/:vendorSlug/profile` | Now returns `{ vendor, categories }`. `vendor` gains `official` and `joinedAt`. `categories` lists `{ slug, count }` for the seller's public listings, most-used first, at most 30. |

No database changes and no new indexes. Responses still never contain the vendor's database ID, contact or registration data, review notes or ownership.

## Security boundary

Every read starts from the available-seller rule (`availableVendorStatus`), so pending, rejected, suspended, paused and unfinished sellers return 404, and an unknown seller returns the same 404, so a hidden seller can't be detected. Previews and category counts use the same listing rules as the public catalogue: only published and approved listings, plus GreenFarm's older products saved before ownership existed. A listing whose `vendorId` is an array is never accepted. Seller IDs used for these queries come from the registry read, never from the request.

## File documentation

Paths are relative to the repository root.

| File | Responsibility and data flow | Isolation, security and performance |
| --- | --- | --- |
| `backend/services/publicVendors.ts` | Adds product previews to directory results, adds `official` and `joinedAt`, and adds `publicVendorPage()` (profile plus category counts). | Allowlisted projections only. Preview and category queries take trusted vendor IDs and apply public listing rules. Previews are index-backed and limited to three per seller. |
| `backend/controllers/vendorController.ts` | The public profile handler returns `publicVendorPage()`. | Unknown and hidden sellers both answer 404. |
| `backend/tests/marketplace-models.test.ts` | New test for previews (newest three in stock; sold-out, draft and pending excluded; no private fields), category counts, `official`, `joinedAt` and GreenFarm's older products. The public-profile allowlist test now includes `official` and `joinedAt` and the response's two keys. | Asserts that one seller's categories never include another's and that hidden sellers return 404. |
| `frontend/src/frontApisRoute/vendors.ts` | Adds the preview, category and new profile fields to the public types. The profile call returns `{ vendor, categories }`. | Types only; the server decides what is visible. |
| `frontend/src/components/common/VendorCard.tsx` | Rebuilt card with description, previews and "View vendor". `VendorLogo` gains a large size for the profile header. | Stateless; renders public fields only. |
| `frontend/src/pages/MarketplaceVendors.tsx` | Directory cards use h2 headings. The profile adds trust details, category chips, search, sort, stock filter, product count, filter-aware pagination and empty states. | The product query always pins the seller to the route (`vendorListingQuery`). |
| `frontend/src/utils/catalogFilters.ts` | Adds `vendorListingQuery()` and `hasListingFilters()`. | Prevents the URL from selecting another seller on a profile. |
| `frontend/tests/catalog-filters.test.ts` | Tests that the profile query ignores a `vendor` or `location` from the URL and keeps the other filters, and when filters count as active. | |

## Verification

- Backend: type-check clean, full test suite passes.
- Frontend: type-check clean, full test suite passes.
- Browser check on an in-memory database with made-up sellers (headless Edge, desktop and phone widths): directory, profile, category filter, no-match state, GreenFarm's own profile, the home page's sellers section, and the crafted `?vendor=` link. No console errors.

## Not in this phase

- Featured vendors, featured and recommended products, and the marketplace benefits strip (Phase 7 gaps, waiting on decisions).
- Public contact details (needs a seller opt-in).
- Checkout for independent sellers: their products show "Online checkout unavailable" until multi-vendor checkout is built.
