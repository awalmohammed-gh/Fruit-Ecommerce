# Home page redesign, exact stock, paid Product Boosts and Official Store adverts

Since 2026-12-22. The home page is rebuilt as a row of product sections that load as the shopper scrolls. Every product
card now shows the seller's exact stock. The old "featured products" shelf, which staff filled by hand and which looked
like advertising, is deleted. Its place is taken by **Sponsored Products**: products whose seller paid for a **Product
Boost**. The hero banner is unchanged.

Later the same day, at the owner's request, the order changed (Flash Deals and Affordable Finds near the top), an
"Explore our services" box with the main categories was added, and sellers can pay for an **Official Store advert**:
their whole store in its own row on the home page.

## What shoppers see

The home page, top to bottom (`frontend/src/pages/Home.tsx`):

| # | Section | Where the products come from |
| --- | --- | --- |
| 1 | Hero banner | Unchanged. |
| 2 | What we offer | A soft green panel of twelve colour tiles, the same on phones, tablets and desktops, one for each thing GreenFarm offers, each opening its page (`StoreOffers.tsx`). When they are wider than the page the row slides every 3 seconds and can be swiped; it waits while someone uses it (`useAutoSlide.ts`). Replaced the Shop by Category circles, removed 2026-12-22. |
| 3 | Flash Deals | Products on sale and in stock, biggest discount first (the existing product list). The store's orange background on every screen. |
| 4 | Affordable Finds | In stock and priced inside the admin's range, starting at GH₵5–50 (`GET /api/home/affordable`). |
| – | Promotions, home top banner | Admin campaigns and promo banner, unchanged (shown only when set). |
| 5 | Recently Viewed | The shopper's own last 20 products, with a Clear button. |
| 6 | Sponsored Products | Paid, running boosts on public, in-stock products (`GET /api/home/sponsored`). Gold background, "Sponsored" on every card. |
| 7 | Explore our services | Three links: Become a seller (`/sell`), Become a delivery partner (`/delivery-partner/apply`), Advertise with us (`/promote-your-brand`). Below them, the 11 main categories as larger photo tiles. |
| 8 | "<Store> Official Store" | One store with a paid Official Store advert running now: its name, logo, "Official Store" and "Sponsored" labels, its public in-stock products (best rated first) and Visit store (`GET /api/home/official-store`). Green background. Hidden while no store has paid. |
| 9 | Popular Products | Most units on **delivered** orders in the last 30 days, at most 3 per seller first, then the best rated (`GET /api/home/popular`). |
| – | Advertise your brand | The invitation to brands (2026-12-24), since 2026-12-25 right below the popular products: a small moving copy of the store. See `BRAND_ADVERTISING.md`. |
| 10–12 | Vegetables, Grains, Fruits | Best rated, in stock, in those categories (the existing product list). |
| – | Home middle banner | Admin promo banner, unchanged. |
| 13 | Meat, Fish & Seafood | As above, both categories in one row. |
| 14 | Shop by Vendor | The seller cards, featured sellers first. |
| – | Become a delivery partner banner | Unchanged. Kept for now; the owner decides whether to remove it now that the services box links to the same page. |
| – | Home bottom banner | Admin promo banner, unchanged. |
| 15 | More Products to Explore | All public in-stock products, newest first, one row's worth at a time with a Load more button (at most 96, then a link to the full shop). |

- Each row slides sideways (arrow buttons on wide screens, a swipe on phones). A row loads only when it comes near
  the screen, and a row with nothing to show is left out completely.
- **Removed:** the separate aisles block (it repeated Shop by Category), the mango block, the fixed vendor picture,
  the Flash Sales / Deals of the Week / New Arrivals shelves (folded into one Deals row) and the featured products
  shelf.
- **Product cards** show: the picture, a Sponsored label (only in the Sponsored row), a discount or "New" badge, the
  name, "Sold by …", the rating, the price and unit, the stock line, and Add to basket.
- **Stock line:** "18 in stock" (with the unit, for example "18 kg in stock"), "Only 3 left" when the stock is at or
  below the low-stock level (staff setting, starting at 5), or "Out of stock". This is the seller's real number for
  every seller. Before, independent sellers' stock was hidden behind ranges. The product page shows the same exact
  number for each option.
- **Recently Viewed:** opening a product page for 1.5 seconds records it. A guest's list is kept only in their own
  browser (`localStorage`, key `greenfarm.recently-viewed`). A signed-in customer's list is saved to their account, so
  it follows them to another device. After a guest signs in, their browser's list is added to the account the next time they open the home page or a
  product. Products that are no
  longer public are left out when the row is shown.
- **Wishlist** was not part of this change; it was added later (`PHONE_NAVIGATION.md`).

## Rules (all enforced on the server)

| Topic | Rule |
| --- | --- |
| Prices and stock | Never taken from the browser. Cards are read from the database. The basket and checkout check stock again, and stock goes down when an order is placed, as before. |
| Cached rows | Affordable, Popular, the product lists and Recently Viewed cards may be cached for up to a minute (the same as category pages). Sponsored is cached 30 seconds. A customer's own Recently Viewed list is never cached (`private, no-store`). |
| Who appears | Only products that already pass the public rules (live, approved, seller open). Rows that promise stock only show products in stock. |
| Fair sharing | Affordable takes one product from each seller in turn and the starting seller changes daily. Popular shows at most 3 per seller before others. Sponsored rotates every 10 minutes. |
| Sponsored label | Only a boost that is **paid and running** (status `active`, inside its dates) on a public, in-stock product shows the label. Nothing else can show it. |

## Paid Product Boosts

### Settings (Super Admin only)

**Admin → Marketing → Boosts** (`/admin/marketplace/boosts`). Boosts are **off** until the Super Admin:

1. Adds at least one package: a name, the number of days (1–60) and the price (GH₵1–100,000). There can be up to 8 packages.
   Since 2026-12-23 also a short description, a "Recommended" badge and an order (BOOSTS_V2.md, step 2).
2. Sets how many boosts one seller may have waiting or running at a time (1–20, starting at 3).
3. Switches boosts on.

A package's name, days and price are copied onto each boost when it is bought, so a later price change never changes
a boost already paid for. Other marketing staff can see the list of boosts and stop one, with a reason (5–300 characters).

### Buying a boost (seller)

**Seller → Boosts** (`/seller/boosts`). Only the owner or a team member allowed to handle payouts can buy. Everyone in
the team can see the page. Since 2026-12-23 each package is a price card with **Select Plan** (BOOSTS_V2.md). The form
shows every choice at once, with no drop-down lists:

1. **Package:** a card from the Super Admin's list. The price is the package's price, never a figure from the form.
2. **Product:** one of the seller's own live, in-stock products (search box, 30 shown at a time). One product can
   have only one boost waiting or running.
3. **How to pay:**
   - **Mobile money:** the seller picks the network and types the phone number. Paystack sends an approval request
     to that phone. If Paystack asks for a code (OTP), the seller types it in the box that appears. The page checks
     every 15 seconds for up to 12 minutes, and the seller can check now or cancel. The boost starts only when
     Paystack confirms **the exact amount, in cedis, for this reference**. If nothing is approved within 10 minutes,
     the boost is marked failed and no money is taken. The phone number is stored masked.
   - **From earnings:** the price is taken from the money GreenFarm is holding for the seller (what is waiting,
     what is ready to pay and earlier corrections). It is offered only when seller payouts are open and the seller
     holds at least the price. The boost starts at once and a "Boost" line (a negative correction) appears on the
     seller's Earnings page and lowers the next payout. Two purchases at the same moment can't spend the same money:
     the seller's record is locked while the first one is saved.
4. The boost runs for the package's days from the moment it is paid. When it ends it simply stops showing. Ended
   boosts are closed when the next request reads them; no timed job is needed.

### What can go wrong, and what happens

| Case | Result |
| --- | --- |
| Paystack reports an amount, currency or reference that doesn't match | The boost is marked **problem**, it does not start, and the office is notified with a link to the Boosts page. |
| The payment is confirmed after the product got another boost (clash) | Also **problem**, with a notice to the office. |
| The same Paystack notice arrives twice | Handled once; the second changes nothing. |
| Staff stop a running boost | It stops showing at once. The money is **not** returned automatically. A refund, if agreed, is done by hand (a correction on the seller's earnings, or a mobile money transfer). |
| Seller cancels while waiting, or the 10 minutes pass | The boost is cancelled or failed. If Paystack still confirms the right amount afterwards, the boost starts after all (the seller paid for it), unless another boost now runs for that product: then it is marked problem and the office is notified. Cancelling first asks Paystack, so money already taken starts the boost instead. |

The Paystack notice address is the existing one (`/api/payments/paystack/webhook`). Boost references look like
`GF-BST` + 8 + 10 hexadecimal characters, so the existing signature check and reference check apply. No new key or
environment variable is needed. The Paystack secret key stays on the server.

Notices about boosts use the seller's money notification type, so a phone's lock screen shows only a general line.

## Official Store adverts

The same Boosts pages, the same two ways to pay and the same rules as Product Boosts, for a whole store:

- **Packages:** the Super Admin keeps a second list, "Official Store packages" (name, days 1–60, price), next to the
  Product Boost packages. The same switch turns both on and off.
- **Buying:** on Seller → Boosts, the owner chooses **Boost Store** and a plan. The form has no product step:
  how to pay, then the network and number for mobile money. The store needs at least one live product in stock and
  must be open for orders. Only **one** advert per store can be waiting or running at a time.
- **Paying:** mobile money (Paystack, exact amount, started only when Paystack confirms) or from earnings (a
  negative "Store advert" correction on the Earnings page). Everything in "What can go wrong" above applies the same.
- **On the home page:** one paid store at a time. When several stores have paid, they take turns every 10 minutes. A
  store whose products are all sold out is skipped. The row is labelled Sponsored and Official Store.
- **Staff:** the Boosts list shows both kinds ("Product Boost" or "Official Store advert") and either can be stopped.
- **Seller welcome page:** `/sell#advertise` explains Sponsored Products and the Official Store row, for
  sellers; the page for brands links to it.

## Featured products deleted, featured sellers kept

- The admin page is now **Admin → Marketing → Featured Sellers** and lists sellers only, with a note pointing to Boosts.
- `GET /api/content/featured/products` and `PUT …/featured/products` are removed (they now answer 404).
- The list of featured product IDs already saved in the database (`SiteContent.featured.products`) is **left as it
  is**. Nothing reads or writes it any more. Deleting it would be a separate, approved database change.

## Staff settings

**Admin → Settings → Homepage sections**, new panel **Homepage sections** (stored in `SiteContent.home`):

| Setting | Starts at | Limits |
| --- | --- | --- |
| Show or hide each of the 13 sections (including the services box and the Official Store row) | All shown | – |
| Products in each row | 12 | 4–24 |
| "Only N left" from | 5 | 1–100 |
| Affordable Finds price range | GH₵5 to GH₵50 | 0–100,000; the lowest can't be above the highest |

The default headings for content never saved are now "Shop by Category" and "Popular Products". Headings staff already
saved are kept.

## API

| Request | Who | What |
| --- | --- | --- |
| `GET /api/home/affordable?limit=` | Public | Affordable Finds cards and the price range used. |
| `GET /api/home/popular?limit=` | Public | Popular Products cards. |
| `GET /api/home/products?ids=` | Public | Current cards for up to 20 product IDs, in the order asked (guest Recently Viewed). |
| `GET /api/home/sponsored?limit=` | Public | Sponsored cards. |
| `GET /api/home/official-store?limit=` | Public | `{ store: { name, slug, logo } \| null, products }`: one paid store and its cards (30-second cache). |
| `GET /api/home/recent` | Signed-in customer | Their own Recently Viewed cards. |
| `POST /api/home/recent` `{ ids }` | Signed-in customer | Adds viewed products (240 requests per 15 minutes). Answers 204. |
| `DELETE /api/home/recent` | Signed-in customer | Clears their list. Answers 204. |
| `GET /api/products?category=a,b` | Public | The product list now accepts up to 5 categories at once (used by Meat/Fish/Seafood). |
| `GET /api/vendors/:slug/boosts` | Seller team | The packages, the seller's boosts and what can be paid from earnings. |
| `POST /api/vendors/:slug/boosts` | Owner / payouts | Buy a boost: `{ productId, packageId, method, phone?, network? }`, or an Official Store advert with `kind: "store"` and no product. 20 per 15 minutes. |
| `POST /api/vendors/:slug/boosts/:id/code` | Owner / payouts | The Paystack code, when asked for. |
| `POST /api/vendors/:slug/boosts/:id/check` | Owner / payouts | Asks Paystack now. |
| `POST /api/vendors/:slug/boosts/:id/cancel` | Owner / payouts | Cancels a boost still waiting for payment. |
| `GET /api/admin/marketplace/boosts?status=` | Marketing staff | The newest 100 boosts, filtered by status. |
| `PUT /api/admin/marketplace/boosts/settings` | Super Admin | Packages, the limit per seller and the on/off switch. `seenUpdatedAt`: refused (409) when they were changed since. |
| `POST /api/admin/marketplace/boosts/:id/stop` | Marketing staff | Stops a boost, with a reason. |

## Database

Four new collections, all listed in `prepareDatabase` so their indexes are built when the server starts:

| Collection | What | Indexes |
| --- | --- | --- |
| `boostsettings` | One document (`_id: "boost"`): the switch, the two lists of packages and the limit per seller. | None beyond `_id`. |
| `productboosts` | One document per boost bought. | `{ product: 1 }` unique where `open: true` (one waiting or running boost per product); `{ status: 1, endsAt: 1 }` (running boosts, and closing ended ones); `{ vendorId: 1, createdAt: -1 }` (a seller's boosts); `{ createdAt: -1 }` (the staff list); `{ payment.reference: 1 }` unique where a reference exists (one boost per Paystack payment). |
| `storeboosts` | One document per Official Store advert bought (its own collection, so the Product Boost indexes are untouched). | `{ vendorId: 1 }` unique where `open: true` (one waiting or running advert per store); `{ status: 1, endsAt: 1 }` (the Official Store row); `{ vendorId: 1, createdAt: -1 }` (a seller's adverts); `{ createdAt: -1 }` (the staff list); `{ payment.reference: 1 }` unique where a reference exists. |
| `recentviews` | One document per signed-in customer (`_id` = the customer), with up to 20 products. | None beyond `_id`. |

Changed: `selleradjustments.kind` accepts `boost`, and the new fields `boost` or `storeBoost` point to what it paid for.
`sitecontents` gains the `home` block. **No existing index or document is changed or deleted.** No migration runs.
See [backend/DATABASE_INDEXES.md](backend/DATABASE_INDEXES.md).

## Performance

- The home page no longer loads every shelf at once: each row asks for its products only when it comes near the
  screen, and each row is one request.
- Popular Products' sales ranking is worked out at most once every 10 minutes per server and uses the existing
  `{ status, createdAt }` order index.
- Affordable reads at most a fixed number of candidates, newest first, before sharing them between sellers.
- Recently Viewed for a signed-in customer is one document read by its `_id`. The cards for it are one request of at
  most 20 IDs.
- Public rows are cached by the CDN (60 seconds, Sponsored 30 seconds), so most visitors never reach the database.

## Files

### Back end — new

| File | What it does |
| --- | --- |
| `config/homeSections.ts` | The 11 section keys in order, the starting values (low stock 5, price range 5–50, 12 per row) and their limits. Must match `frontend/src/utils/homeSections.ts`. |
| `models/BoostSettings.ts` | The single settings document for boosts: switch, packages (name, days, price, active), limit per seller, who saved it. Exports the limits. |
| `models/ProductBoost.ts` | One boost: seller, product and its name, the package copied at purchase, status (`awaiting-payment`, `active`, `ended`, `failed`, `cancelled`, `stopped`, `problem`), the `open` flag, dates, and the payment (method, reference, masked phone, network, Paystack's answer, paid time, earnings correction), notes and who stopped it. Five indexes, above. |
| `models/RecentView.ts` | A signed-in customer's Recently Viewed list (up to 20 products with the time viewed). |
| `services/homeDiscovery.ts` | The row helpers: row size within limits, taking one card per seller in turn, Affordable Finds, Popular Products (with its 10-minute ranking cache) and current cards for a list of IDs (at most 20). |
| `services/boosts.ts` | Everything about boosts: reading and checking settings, what can be paid from earnings, the seller's list, buying (checks), paying from earnings (in a transaction with the seller locked), paying by mobile money (Paystack charge), the code step, settling Paystack's answer (exact amount, currency and reference; problem or failed otherwise), cancelling, stopping, and the Sponsored cards (rotated every 10 minutes). |
| `services/recentViews.ts` | Saves viewed product IDs for a customer (only real, existing IDs, newest first, at most 20), reads their cards, and clears the list. |
| `controllers/homeController.ts` | The public row requests (affordable, popular, cards by IDs), with the one-minute catalogue cache. |
| `controllers/boostController.ts` | The seller's boost requests, the staff list / settings / stop requests, and the public Sponsored list (30-second cache). |
| `controllers/recentViewController.ts` | A customer's own Recently Viewed: read (never cached), record and clear. |
| `routes/homeRoutes.ts` | Mounts the `/api/home` requests and the rate limit on recording views. |
| `tests/home-discovery.test.ts` | 8 tests: exact stock on cards, several categories at once, fair sharing, the Affordable range, Popular from delivered sales, cards by IDs, the homepage section settings, and Recently Viewed (own list, newest first, at most 20). |
| `tests/product-boosts.test.ts` | 6 tests with a fake Paystack: boosts off until the Super Admin saves packages; paying from earnings (only while payouts are open, only up to what is held, once); only the seller's own live in-stock products and the per-seller limit; mobile money started only on Paystack's confirmation, once; codes, wrong amounts, refusals, lapsed requests and cancelling; the Sponsored row (running, public, in stock only), boosts ending and staff stopping one. |

### Back end — changed

| File | Change |
| --- | --- |
| `app.ts` | Mounts `homeRoutes(config)` at `/api/home`. |
| `config/database.ts` | Lists `BoostSettings`, `ProductBoost` and `RecentView` in `prepareDatabase`. |
| `config/siteDefaults.ts` | Default headings "Shop by Category" and "Popular Products" (only for content never saved). |
| `controllers/cartController.ts`, `services/checkout.ts` | Comments only: stock shown to shoppers is now exact; the checks are unchanged. |
| `controllers/contentController.ts`, `services/content.ts` | Include the new `home` settings when content is read and saved. |
| `controllers/featuredController.ts`, `services/featured.ts`, `routes/contentRoutes.ts` | Featured **sellers** only. The products handler and its route are removed; saving sellers no longer touches the stored product list. |
| `controllers/momoController.ts` | The Paystack notice sends boost references to `settleBoostPayment`, everything else to the order payment as before. |
| `controllers/productController.ts` | `category` accepts up to 5 categories separated by commas. |
| `middleware/validateContent.ts` | Checks the `home` settings (switches, numbers within limits, lowest price not above highest). |
| `models/SellerAdjustment.ts` | New kind `boost` and the `boost` field. |
| `models/SiteContent.ts` | New `home` block; a note that `featured.products` is kept but unused. |
| `routes/adminRoutes.ts` | The three staff boost requests under `/marketplace/boosts` (marketing duty; settings Super Admin only). |
| `routes/vendorRoutes.ts` | The five seller boost requests with their permissions and rate limit. |
| `services/paystack.ts` | Exports the existing charge and verify calls so boosts can use them; no behaviour change. |
| `services/publicCatalogue.ts` | Stock is no longer masked for independent sellers; cards carry the stock unit (`unitStock`). |
| `tests/marketplace-featured.test.ts` | Rewritten for sellers only; checks the products request is gone and the stored list is untouched. |
| `tests/marketplace-models.test.ts`, `preorders.test.ts`, `query-performance.test.ts`, `selling-options.test.ts`, `vendor-checkout.test.ts` | Expect exact stock instead of masked stock. |

### Front end — new

| File | What it does |
| --- | --- |
| `components/card/productCard.css` | Styles for the new product card (badges, Sponsored label, Sold by, stock line). |
| `components/landing/ExploreProducts.tsx` | More Products to Explore: in-stock products, newest first, one row's worth per page, Load more, no duplicates, at most 96. |
| `components/landing/RecentlyViewed.tsx` | The Recently Viewed row with its Clear button; guest list from the browser, customer list from the account. |
| `frontApisRoute/boosts.ts` | Boost types, status labels and requests (seller, staff and Sponsored). |
| `frontApisRoute/home.ts` | Requests for Affordable, Popular, cards by IDs and the customer's Recently Viewed. |
| `pages/admin/AdminBoosts.tsx` | Staff Boosts page: Super Admin settings form (switch, limit, package rows), status filter, table, Stop dialog. |
| `pages/seller/SellerBoosts.tsx` | Seller Boosts page: the buy form (product, package, payment, all visible), the mobile money waiting panel (code, check, cancel) and the table of boosts. |
| `utils/homeSections.ts` | The section keys and labels for the settings panel; matches the back end list. |
| `utils/recentList.ts` | Pure list logic for Recently Viewed (limit 20, newest first, reading a stored list safely). |
| `utils/recentlyViewed.ts` | Reads and writes the guest list in `localStorage`, records views (to the account when signed in), merges the guest list on sign-in and clears. |
| `utils/stockLabel.ts` | Turns stock, unit and the low-stock level into "18 kg in stock", "Only 3 left" or "Out of stock". |
| `tests/recently-viewed.test.ts` | 3 tests for the Recently Viewed list logic. |
| `tests/stock-label.test.ts` | 4 tests: the stock line, pre-orders never shown as stock, settings defaults, and every seller's stock limiting the quantity. |

### Front end — changed

| File | Change |
| --- | --- |
| `App.tsx` | Routes for the seller Boosts page (`/seller/boosts`) and staff Boosts page (`/admin/marketplace/boosts`), both loaded only when opened. |
| `components/card/ProductCard.tsx` | Rewritten card: Sponsored label (only when asked), badges, Sold by, exact stock line. |
| `components/landing/ProductShelf.tsx` | Rewritten as one sliding row used by every product section; loads when near the screen, hidden when empty. |
| `components/landing/VendorDiscovery.tsx` | Heading "Shop by Vendor". |
| `components/product/ProductTabs.tsx`, `components/product/VariantPicker.tsx` | Show the exact stock of each option. |
| `frontApisRoute/content.ts` | Types for the `home` settings; banner place descriptions updated. |
| `frontApisRoute/earnings.ts` | A correction may be of kind `boost`. |
| `frontApisRoute/featured.ts` | Featured sellers only. |
| `frontApisRoute/platformAdmin.ts`, `pages/admin/lib/staffJobs.ts` | Wording: featured sellers and boosts. |
| `pages/Home.tsx` | The new section order, respecting the staff switches and row size. |
| `pages/home.css` | Old shelf, aisle, mango, promo and featured styles removed; styles for the sliding rows, product grid, Load more and phones added. |
| `pages/ProductPage.tsx` | Records a view after 1.5 seconds; exact stock. |
| `pages/admin/AdminFeatured.tsx` | Featured sellers only, with a note pointing to Boosts. |
| `pages/admin/AdminSettings.tsx` | Homepage description mentions the sections. |
| `pages/admin/lib/navigation.ts` | "Featured Sellers" and the new Boosts menu item with its permission. |
| `pages/admin/settings/HomepageSettings.tsx` | New Homepage sections panel. |
| `pages/seller/SellerLayout.tsx`, `pages/seller/lib/navigation.ts` | The Boosts menu item and its icon. |
| `types/index.ts` | `unitStock` on product cards. |
| `utils/orderLimits.ts` | The masked-stock helper is removed. |
| `tests/seller-groups.test.ts`, `tests/seller-navigation.test.ts` | Expect exact stock and the Boosts menu item. |

### Changed again the same day (new order, services box, Official Store adverts)

| File | Change |
| --- | --- |
| `backend/models/StoreBoost.ts` (new) | One Official Store advert: seller, store name, package copy, status, `open`, dates, payment, note. Five indexes, above. |
| `backend/models/ProductBoost.ts` | The package and payment parts are now named schemas (`boostPackageSchema`, `boostPaymentSchema`) that StoreBoost uses too. Fields and indexes unchanged. |
| `backend/models/BoostSettings.ts` | New `storePackages` list (at most 8). |
| `backend/models/SellerAdjustment.ts` | New `storeBoost` field. |
| `backend/config/database.ts` | Lists `StoreBoost` in `prepareDatabase`. |
| `backend/config/homeSections.ts`, `frontend/src/utils/homeSections.ts` | New order; new sections `services` and `officialStore`. |
| `backend/services/boosts.ts` | Both kinds of advert are bought, paid, settled, cancelled and stopped by the same code (`kindOf`, `findAdvert`, `advertName`); new `buyStoreAd` and `officialStore`; store packages checked in `cleanSettings`. Product Boost rules and messages unchanged. |
| `backend/controllers/boostController.ts` | `kind: "store"` buys a store advert; the seller overview adds the store packages and whether the store can be advertised; the staff list shows both kinds; new public `officialStore`. |
| `backend/routes/homeRoutes.ts` | `GET /official-store`. |
| `backend/tests/product-boosts.test.ts` | New test: store packages, one per seller, earnings and mobile money, the home row, stopping, a store with nothing in stock. |
| `frontend/src/components/landing/ServicesAndCategories.tsx` (new) | The services box and the main category photo tiles. Restyled the same day at the owner's request: a dark green top with three service cards, then photo cards with the category name on the photo, and an All products card. |
| `frontend/src/components/landing/OfficialStore.tsx` (new) | The paid Official Store row; hidden while none is running. |
| `frontend/src/components/landing/ProductShelf.tsx` | A `badge` slot beside the title and the `store` colour. |
| `frontend/src/pages/Home.tsx` | The new order; "Deals" is now "Flash Deals". |
| `frontend/src/pages/home.css` | Row colours (Flash Deals red, Sponsored gold, Official Store green), labels, the services box and category tiles; section links stay on one line. |
| `frontend/src/frontApisRoute/boosts.ts` | Types for both kinds, store packages, `officialStore` request, `advertName`. |
| `frontend/src/pages/seller/SellerBoosts.tsx` | "Advertise my store" with the same form, without the product step; both kinds in the table. |
| `frontend/src/pages/admin/AdminBoosts.tsx` | The Official Store package list next to the Product Boost list; both kinds in the table. |
| `frontend/src/pages/sellerCenter/SellerWelcome.tsx` | New "Advertise with us" section (`#advertise`). |

### Front end — deleted

`components/landing/PopularProduct.tsx`, `components/landing/DealsShelf.tsx` and `components/landing/CategoryAisles.tsx`,
replaced by `ProductShelf`.

## Tests run before merging

- Back end: type check clean; **441 of 441 tests passed** (`npx tsx --test tests/*.test.ts`), after the second change.
- Front end: type check and lint clean; **220 of 220 tests passed**; the production build succeeded. The build warns
  that one file is over 500 kB (about 523 kB); this was not compared with the previous build.
- Browser walk-through against a temporary in-memory database and a fake Paystack, at desktop, tablet and phone
  widths: the section order, Sponsored only on the paid product, the removed blocks gone, exact stock, guest Recently
  Viewed and Clear, the seller Boosts form (no drop-down lists), and the staff Boosts, Featured Sellers and Homepage
  sections pages. After the second change it also checked: the new order, the row colours, the three service links
  and 11 category tiles, the Official Store row (name, labels, only that store's in-stock products, Visit store),
  Recently Viewed after the banners and before Sponsored, the seller's store form (no product step, no drop-downs,
  price on the Pay button) and the store packages on the staff page. All passed, no page errors.

## Open points

- Sellers' exact stock is now public. Sellers should be told, and the seller agreement may need a line about it.
- Boost and store advert refunds are done by hand.
- The "Become a delivery partner" banner is still on the home page; the owner decides whether to remove it.
- The old featured product IDs remain in `SiteContent.featured.products` until a cleanup is approved.
