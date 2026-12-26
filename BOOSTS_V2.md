# Boost packages as price cards (Boosts V2)

Sellers buy Product Boosts and Store Boosts from price cards, like choosing a subscription, but each payment is made
once: nothing renews or is charged again by itself. How boosts are paid, started, shown and stopped is unchanged and
described in HOME_REDESIGN.md ("Paid Product Boosts" and "Official Store adverts").

## Done: step 1, the seller page (2026-12-23)

**Seller → Boosts** ("Boost Your Business"):

1. **Boost Products** or **Boost Store**: two buttons in view. Each has its own packages. `?type=store` opens the second.
2. **Price cards**: name, price, "One-time payment", days, what it covers, benefits and Select Plan. All packages on sale
   are shown (up to 8 of each kind), in the Super Admin's order.
3. **Select Plan**: the product (product boosts only) and how to pay.
4. **Check your boost**: plan, product or store, place, days, start, expected end, payment and amount. Nothing is sent
   before **Pay GH₵…**. That button waits 0.7 seconds, so a double tap on Continue can't pay.

When a kind can't be bought, the page says why and its buttons are off.

### Benefits

The ticks on a card are written in the code (`frontend/src/utils/boostPackages.ts`) from what the server really does.
Nobody can type a promise. Step 5 below lists the places. Add a place there only when shoppers can see it.

### New server checks

| Check | Why |
| --- | --- |
| The page sends the price and days the seller saw (`seenPrice`, `seenDays`). If the package has changed, the answer is 409 with the new price, and nothing is charged or saved. | A seller never pays a price they didn't see. The amount still comes only from the saved package. Pages opened before this change don't send them and are not checked. |
| A package that includes the home page can't be bought while that row is hidden (Settings → Homepage sections). | Shoppers wouldn't see it there. Running boosts are not changed. The staff Boosts page says so too. |
| Boosts that have just ended, and mobile money requests that lapsed, no longer count towards the seller's limit. | They used to count until the seller opened the page again. |

No new collection, field, index, migration, npm package or environment variable.

### Files

| File | What it does |
| --- | --- |
| `backend/services/boosts.ts` | `homeRows` (which rows are shown), `sameAsSeen` (package unchanged), and the limit counted after ended and lapsed boosts are closed. |
| `backend/controllers/boostController.ts` | Passes on `seenPrice` and `seenDays`; sends `onHome` to the seller and staff pages. |
| `frontend/src/components/admin/BoostPackageCard.tsx`, `.module.css` (new) | One package as a price card, and the grid of cards. |
| `frontend/src/pages/seller/BoostPurchaseDialog.tsx` (new) | The two buying steps. Replaces the old form. |
| `frontend/src/pages/seller/SellerBoosts.tsx`, `.module.css` (new) | The page: two kinds, cards, requests waiting for payment, the list of boosts, how it works. |
| `frontend/src/utils/boostPackages.ts` (new) | The benefits, why a kind can't be bought, and the expected end. |
| `frontend/src/pages/admin/AdminBoosts.tsx` | A note when a row is hidden. |
| `frontend/src/frontApisRoute/boosts.ts` | Types for the above. |
| `backend/tests/product-boosts.test.ts`, `frontend/tests/boost-packages.test.ts` (new) | Tests. |

## Step 2: Package Management for the Super Admin (built 2026-12-23)

**Admin → Marketing → Boosts**, Super Admin only (other marketing staff still only read the packages):

- Two tabs, **Product Boost** and **Store Boost**, each with up to 8 packages in the order sellers see them.
- Each package: move up or down, on sale or not, how many were sold, Edit and Remove. Remove asks first.
- **Add a package** and **Edit** open a form with the card sellers will see beside it. New: a short description (at most
  120 characters) and **Recommended**, a badge on at most one package of each tab. Benefits still can't be typed.
- Every change is saved at once; there is no "Save packages" button any more. "Save limit" saves the limit per seller.

### Rules

| Rule | Why |
| --- | --- |
| Each save sends the version of the settings the page showed (`seenUpdatedAt`). If they were saved again since, the answer is 409, nothing is saved and the page loads the new ones. | All settings are one record, so an old window could otherwise put old prices back. Pages opened before this change don't send it and are not checked. |
| At most one recommended package in each list (400). | The badge means one clear suggestion by GreenFarm. It is not "most popular": nothing is measured. |
| **Sold** counts paid boosts, whatever happened to them later (ended, stopped, deleted from a list). Waiting, failed and cancelled ones don't count. | It is a count of real purchases. |
| Boosts now keep the ID of their package. Older ones don't have it and count for the first package with the same name and days. | No migration. A package renamed before 2026-12-23 may miss old sales in its count; income reports are not affected. |

### New fields (all optional; no migration, no index)

- `BoostSettings.packages[]` and `storePackages[]`: `description`, `recommended`.
- `ProductBoost.package.packageId` and `StoreBoost.package.packageId`.
- `GET /api/admin/marketplace/boosts` also answers `sold: { product: { id: count }, store: { id: count } }`.

### Files

| File | What it does |
| --- | --- |
| `backend/models/BoostSettings.ts`, `ProductBoost.ts` | The new fields. |
| `backend/services/boosts.ts` | `cleanPackages` checks them, `soldPackages` counts, buying keeps the package ID. |
| `backend/controllers/boostController.ts` | `sold`, `seenUpdatedAt`, and the description and badge for sellers. |
| `frontend/src/pages/admin/boosts/PlatformSettings.tsx`, `BoostPackages.tsx`, `PackageRow.tsx`, `useBoostSettings.ts` | The switch, the limit, the tabs and the lists. Since the page's redesign (2026-12-23) in place of `BoostPackageManager.tsx`. |
| `frontend/src/pages/admin/BoostPackageDialog.tsx` (new) | Adding and editing, with the preview. |
| `frontend/src/utils/boostPackageList.ts` (new) | Moving, putting back, and what is wrong with a package being typed. |
| `frontend/src/components/admin/BoostPackageCard.tsx` | Shows the badge and the description. |

## Step 3: running boosts, history and Boost Again (built 2026-12-23)

**Seller → Boosts**. The old "Your boosts" table is now two parts:

- **Running now**: a card for each running boost: the time left (never rounded up), a bar of the time used, the start and
  end, where it is shown and what was paid. It says so when shoppers can't see it now: the product is out of stock or not
  live, the store has nothing in stock, or the row is hidden on the home page. A paid boost GreenFarm is still checking
  has a card too.
- **History**: boosts that are over, ten at first. Those never paid say "Nothing" under Paid.
- **Boost Again** (owner only; ended, failed and cancelled boosts): opens the usual purchase with the plan and product
  filled in. It is a **new payment at today's price**, and the page says so when the price or days have changed. Nothing
  is charged before "Pay". The seller chooses how to pay again, because the full phone number is never stored.
  - The plan is found by `package.packageId`, or by name and days for boosts bought before 2026-12-23. When it is no
    longer on sale, the seller picks another plan and the product stays filled in.
  - Not offered, with a few words why, when the product already has a boost, is out of stock or not live, or boosts can't
    be bought now. Boosts stopped by GreenFarm never offer it: the seller reads the reason instead.

There are no views, clicks or sales on the cards: nothing counts them yet (step 5).
A running boost is never made longer: a new one can be bought only when it is over.
The server is unchanged: every purchase check from before applies. No new field, index, migration, package or variable.

| File | What it does |
| --- | --- |
| `frontend/src/utils/boostHistory.ts` (new) | Time left, whether it is shown, what Boost Again fills in. |
| `frontend/src/pages/seller/RunningBoosts.tsx` (new) | The cards. Counted again every minute; loads the page again when one ends. |
| `frontend/src/pages/seller/BoostHistory.tsx` (new) | The history table. |
| `frontend/src/pages/seller/SellerBoosts.tsx` | Puts them together. |
| `frontend/src/pages/seller/BoostPurchaseDialog.tsx` | Can open with a product filled in, and shows a changed price. |
| `frontend/tests/boost-history.test.ts` (new) | Tests. |

## Step 4: reminders (built 2026-12-23)

The seller's team (members who may see the products) gets a Seller Center notice, and web push where it is on:

- **Boost ends soon**: once, within the last day. Not for one-day boosts.
- **Boost ended**: once, when its days are over. It opens the Boosts page at the history, with Boost Again.

Never about a boost GreenFarm stopped, one deleted or removed from the seller's list, or one that ended more than three
days ago. While boosts are switched off, the notices don't suggest buying another. No email is sent, nothing is charged.

**When they go out.** The existing 15-minute sweep (`backend/serverless.ts`, `backend/server.ts`) sends them; there is no
new timed job. On Vercel the sweep runs after a visit to the site, so with no visitors a notice waits for the next one.
On a developer's computer it is off. Previews use the live database, so a preview may send a due notice: still only once.

The notice type is `vendor-promotion`, so sellers switch it on their devices under "Product promotions".
New optional fields on ProductBoost and StoreBoost: `remindedAt`, `endNoticeAt`. No index, migration, package or variable.

| File | What it does |
| --- | --- |
| `backend/services/boostReminders.ts` (new) | Finds what is due, marks it and sends the notice in one transaction. |
| `backend/services/boosts.ts` | `closeEnded` and `AdvertFields` are shared with it; nothing else changed. |
| `frontend/src/pages/seller/SellerBoosts.tsx` | Opens at the history for `#boost-history`. |
| `backend/tests/product-boosts.test.ts` | The reminder test. |

## Step 5, part A: more places (built 2026-12-23)

Running boosts are also shown here, marked Sponsored, at no extra charge:

- **Category page**: a Sponsored row above the products, up to four boosted products of that category (or of the
  subcategory or product type the shopper opened).
- **Search**: the same row, only boosted products the search itself finds (words in the name or description).
- **Vendors page**: "Sponsored stores" at the top, up to three stores with a running Store Boost.

Rules:

- First page only, and never on a list the shopper filtered or sorted. With no boost that belongs there, no row.
- Only what shoppers can see and buy: live, in stock, the seller open. More boosts than places take turns every 10
  minutes, like the home page.
- The lists below keep their order and page numbers. Since the last section below, a search shows at most two, and what
  is shown as Sponsored is left out of the list on that page.
- The admin's Homepage sections switch hides only the home page row. A kind whose home row is hidden still can't be
  bought, but one that is running keeps its other places.
- The price cards, the purchase dialog, the running cards, Admin → Boosts, Revenue and /sell name the new places.

| Address | What it answers |
| --- | --- |
| `GET /api/home/sponsored` | As before; now also `?category=` (with `?subcategory=` or `?type=`) and `?q=`. Kept by the CDN for 30 seconds, except a search. |
| `GET /api/home/sponsored-stores` | The store cards, with only what the vendor directory shows. |

| File | What it does |
| --- | --- |
| `backend/services/boosts.ts` | `sponsoredCards` takes extra conditions; `sponsoredStores` (new). |
| `backend/services/publicCatalogue.ts` | `searchFilter`: one rule for the words of a search, used by the list and the row. |
| `frontend/src/utils/sponsoredPlaces.ts` (new) | When a page has a row, and what it asks for. |
| `frontend/src/components/landing/SponsoredRow.tsx` (new) | The row. It slides on phones. |
| `frontend/src/pages/Product.tsx`, `VendorDirectory.tsx` | Show them. |
| `frontend/src/utils/boostPackages.ts`, `boostHistory.ts` | The words sellers read. |
| `backend/tests/product-boosts.test.ts`, `frontend/tests/sponsored-places.test.ts` (new) | Tests. |

No new field, index, collection, migration, package or variable. Brand adverts are unchanged.

## Step 5, part B: views and openings (built 2026-12-23)

Sellers see how often each boost was **seen** and **opened**, in all and place by place, on the running cards and in the
history.

- **Seen**: at least half of the card (for the Official Store row: of the row) was on the screen for a second, with the
  page in front. **Opened**: a product boost, the product's own page; a store boost, any link of its card or row.
- Each counts once for each time a page is opened. Opening counts as seen too. "Add to cart" is not an opening.
- Only while the boost runs (and 5 minutes after, for pages still open). A stopped boost stops counting.
- Boosts that started before this release say "Not counted", never 0 and never half of their numbers.
- Robots and link previews are left out. A signed-in seller's own boosts aren't counted on that
  browser (since the search box step below); signed out, or on another device, they are.
- Nothing about the shopper is sent or kept: no cookies, no sign-in, only the product or store and the place.
- The address is public, so the numbers are a guide, not proof. No price depends on them.
- Several cards go in one request; following a link or leaving the page sends what is waiting.

| Address | What it does |
| --- | --- |
| `POST /api/home/shown` | `{ items: [{ place, what: "seen" or "opened", product: ID }, { ..., store: slug }] }`, at most 40. Always an empty 204, or 400. 600 in 15 minutes from one address. |
| `GET /api/vendors/:slug/boosts` | Each boost now also has `results`: `{ views, clicks, places }`, or null (not counted). |

| File | What it does |
| --- | --- |
| `backend/models/BoostCount.ts` (new) | The new collection: one total for each boost, day and place, with its own unique index. |
| `backend/services/boostCounts.ts` (new) | The rules, adding up, and the results. |
| `backend/models/ProductBoost.ts`, `StoreBoost.ts`, `services/boosts.ts` | A new optional field `counted`, set when a boost starts. |
| `backend/config/database.ts`, `rateLimits.ts`, `routes/homeRoutes.ts`, `controllers/boostController.ts` | The collection's index, the limit and the address. |
| `frontend/src/utils/boostCounts.ts`, `hooks/useBoostCount.ts`, `components/common/CountedBoost.tsx` (new) | Counting on the page, and the words sellers read. |
| `frontend/src/components/landing/ProductShelf.tsx`, `OfficialStore.tsx`, `SponsoredRow.tsx`, `pages/VendorDirectory.tsx` | The places that count. |
| `frontend/src/pages/seller/RunningBoosts.tsx`, `BoostHistory.tsx` | Show the numbers. |
| `backend/tests/product-boosts.test.ts`, `frontend/tests/boost-counts.test.ts` (new) | Tests. |

Existing indexes, prices, payments and brand adverts are unchanged; no migration, package or variable. To undo: remove
the code. The `boostcounts` collection and the `counted` field harm nothing if they stay.

## Places in each package (built 2026-12-23)

The Super Admin chooses where the boosts of each package are shown. First of five steps of "Boost placements and smart
search"; next: the seller dashboard card, search suggestions, sponsored suggestions, and product pages with vendor search.

**Admin → Marketing → Boosts → Add a package or Edit**: "Where it is shown" has one card to tick for each real place, with
a small picture of the page, how many fit at a time and the rule. The seller's card beside it changes at once.

| Kind | Places |
| --- | --- |
| Product Boost | Home page (Sponsored Products), category pages, search results, product pages, search box |
| Store Boost | Home page (Official Store row), Vendors page, vendor searches, search box |

- At least one place, checked by the server; a place of the other kind or an unknown one is refused.
- Each boost keeps a copy (`package.places`) and is shown and counted only there. Changing a package is only for new boosts.
- **Older packages and boosts have no places saved and keep every place they had on 2026-12-23.** New places added later
  must never be given to them (`FIRST_PLACES`). Saving a package from the form saves its places.
- The ticks on the seller's card, "Shown in" and the "Boost started" notice follow the places.
- The page also sends the places the seller saw (`seenPlaces`). If they changed, nothing is charged (409). A page opened
  before this release sends none and is taken to have promised all of them.
- While a home page row is hidden, only packages that include the home page can't be bought. The others can.
- Boost Again says so when the plan's places are no longer the ones the seller had.

New optional fields: `places` in `BoostSettings` packages and in the package copy of `ProductBoost` and `StoreBoost`. No
migration, index, collection, npm package or variable. To undo: remove the code; the field harms nothing if it stays, but
running boosts would then be shown everywhere.

| File | What it does |
| --- | --- |
| `backend/config/boostPlaces.ts` (new) | The places of each kind, those of older packages, and the database condition. |
| `backend/models/BoostSettings.ts`, `ProductBoost.ts`, `BoostCount.ts` | The new field; the list of places moved to the file above. |
| `backend/services/boosts.ts`, `controllers/boostController.ts` | Checking, buying, showing each place's boosts, messages. |
| `backend/services/boostCounts.ts` | Counts only in a boost's own places. |
| `frontend/src/utils/boostPlaces.ts` (new) | The words for each place. |
| `frontend/src/pages/admin/BoostPlacePicker.tsx`, `.module.css` (new) | The cards to tick. |
| `frontend/src/pages/admin/BoostPackageDialog.tsx`, `.module.css`, `boosts/BoostPackages.tsx`, `AdminBoosts.tsx` | The form, each package's places, wording. |
| `frontend/src/utils/boostPackages.ts`, `boostHistory.ts`, `boostPackageList.ts` | Benefits, what can be bought, warnings, Boost Again, form check. |
| `frontend/src/pages/seller/SellerBoosts.tsx`, `BoostPurchaseDialog.tsx`, `RunningBoosts.tsx`, `sellerCenter/SellerWelcome.tsx` | Show the places of each plan and boost. |
| `backend/tests/product-boosts.test.ts`, `frontend/tests/boost-packages.test.ts`, `boost-history.test.ts` | Tests, also that server and store have the same places. |

## Card on the seller's Home page (built 2026-12-23)

Second of the five steps. It sits below "Needs Your Attention", so waiting work always comes first. No pop-ups.

| When | What the seller sees |
| --- | --- |
| Boosts are running | Up to two, the one ending first on top: name, package, time left, seen and opened, "View campaign". Older boosts say their views aren't counted. |
| A boost is in its last day | The time left is marked, with "It doesn't renew by itself. You can boost again when it is over." |
| None is running | Nothing here. The flyer near the top of the page invites the seller (next section). |

- Staff who may see products see the running boosts.
- `canBoost` in the answer says what could really be bought now: boosting on, a plan on sale (not one for a hidden home page row), a
  way to pay, a public product in stock that isn't boosted yet, below the limit, and for the store no open Store Boost.
- Running boosts can't be closed.
- The Home page never waits for the card. If its request fails, the card is left out.

`GET /api/vendors/:slug/boosts/summary` (`catalog:read`) only reads: it never asks Paystack, ends a boost or sends a notice.
Buying checks everything again. No database field, index, migration, package or variable.

| File | What it does |
| --- | --- |
| `backend/services/boosts.ts` (`boostSummary`), `controllers/boostController.ts`, `routes/vendorRoutes.ts` | The summary and its address. |
| `frontend/src/pages/seller/BoostPromo.tsx`, `.module.css` (new), `SellerOverview.tsx` | The card and its place. |
| `frontend/src/utils/boostPromo.ts` (new), `frontApisRoute/boosts.ts` | "Ends soon", the request. |
| `backend/tests/product-boosts.test.ts`, `frontend/tests/boost-promo.test.ts` (new) | Tests. |

## The flyer on sellers' dashboards (built 2026-12-25)

A banner near the top of the seller's Home page, below the heading and notices and above the quick buttons, money and figures. It
replaces the invitation that was in the card above. The picture is only a background; the words and buttons are real text, so
the Super Admin changes a promotion without a developer: **Admin > Boosts > Seller Dashboard Promotion**.

| The Super Admin can | Rules |
| --- | --- |
| Show or hide it | Saved at once. Hidden: nothing is left on the dashboard, and boosts already bought keep running. |
| Change the headline, description and button names | Plain words, at most 80, 200 and 24 characters. |
| Switch each button on or off | At least one stays on. They only open the seller's own Boosts page; no other link is possible. |
| Upload, replace or remove the picture, or use the default | JPG, PNG or WebP, at least 600 × 300. Banner shapes (2.2 times as wide as high, or more) fill the flyer; other shapes stand beside the words; none leaves plain green. |
| See it first | The preview is the same component sellers get, for desktop and mobile. Nothing changes until **Save and publish**. |

The flyer only announces a discount. The price itself is changed in the boost packages.

**Who gets it.** The server decides, in `GET /api/vendors/:slug/boosts/summary` (`flyer`, or null): it is on, the person is the
business's owner (only the owner can pay), and the business is selling. Since 2026-12-25 (the owner's choice) every such owner
sees it as soon as it is on, also before boosts can be bought: its buttons open the Boosts page, which says why a boost can't be
bought yet (not on sale, no way to pay, nothing in stock). When a boost of one kind is already running, its button becomes
"View My Product Boosts" or "View My Store Boost".

**Closing.** × hides that version, for that business on that device. The version grows when the words, picture or buttons
change, so a new promotion shows again; switching off and on doesn't bring it back. The browser keeps only the closed version
and the flyer's height (to hold its place while loading), never the flyer itself, so one that is off can't come back from
the browser. An open page asks again every 5 minutes.

**Saved** in the boost settings record (`BoostSettings.flyer`, optional). No new collection, index or migration: until the first
save the starting flyer is used. It has its own `updatedAt`, so saving packages and saving the flyer never undo each other, and
a page left open that is out of date is refused (409). Every save is in the audit log ("boost-flyer-saved").

**Only the Super Admin** can read the settings, save them (`PUT /api/admin/marketplace/boosts/flyer`) or upload to the `flyer`
folder. The server accepts only the default picture or one uploaded to that folder, and measures it itself.

| File | What it does |
| --- | --- |
| `backend/services/boostFlyer.ts` | Reads, checks and saves the flyer, and decides which seller gets it. |
| `backend/models/BoostSettings.ts`, `controllers/boostController.ts`, `routes/adminRoutes.ts`, `middleware/platformAuth.ts`, `controllers/uploadController.ts` | Its place in the record, the address, and the Super Admin check. |
| `frontend/src/components/boosts/BoostFlyer.tsx`, `.module.css` | The flyer, for the dashboard and the preview. |
| `frontend/src/pages/seller/FlyerSpot.tsx` | Its place on the Home page, and closing it. |
| `frontend/src/pages/admin/boosts/FlyerSettings.tsx`, `FlyerPreview.tsx` | The form and the preview. |
| `frontend/src/utils/boostFlyer.ts`, `pictureSize.ts` | The rules the form checks, and a picture's size. |
| `frontend/public/content/boost-flyer.jpg`, `optimized/boost-flyer-*.webp` | The default picture, in five sizes. |
| `backend/tests/boost-flyer.test.ts`, `frontend/tests/boost-flyer.test.ts` | Tests. |

## Sponsored in the search box (built 2026-12-23)

Fourth of the five steps (the third is SEARCH_SUGGESTIONS.md). A new place, **Search box** (`suggest`), for product and store
packages. Nobody has it until the Super Admin ticks it in a package: older packages and boosts never get it.

| When | What is shown |
| --- | --- |
| Before typing | Up to 4 paid products and stores, as cards above "Trending Searches". |
| While typing | Up to 2 cards on top, when the name matches, or sounds like the text when nothing else in the shop fits (SEARCH_SUGGESTIONS.md). Better matches first. |

- Always in a group of their own called Sponsored, and every card says Sponsored too, with the seller.
- What is shown there isn't repeated in the lists below; the next match takes its place. Paying never changes their order.
- One seller gets at most half of the spots while another seller could be shown; a spot stays empty instead. Turns change
  every 10 minutes.
- Only running boosts of public products in stock, and of open stores with something in stock.
- If they can't be read, there are no paid spots and the search works as before.
- Counted like the other places, once for each time the list is opened, however much is typed. A row behind the phone's
  keyboard isn't counted. In all places, a signed-in seller's own boosts are no longer counted on that browser.

**How long things are kept.** Which boosts can be shown: 20 seconds on each server. Answers while typing: 20 seconds. The
list before typing: 30 seconds on the CDN, and up to 30 more while it fetches a new one. An ended boost is left out at once
by the server; a stopped one is gone from new lists within about a minute and a half at most. Price and stock are read with each answer.

`GET /api/search/sponsored` (new, public) answers `{ sponsored: [{ kind: "product", product } or { kind: "store", store }] }`;
`GET /api/search/suggestions` now has `sponsored` too. No new field, index, collection, migration, package or variable: the
saved `places` and the daily counts accept one more value.

| File | What it does |
| --- | --- |
| `backend/config/boostPlaces.ts` | The new place. |
| `backend/services/searchSponsored.ts` (new) | Which boosts, the turns and the fair share. |
| `backend/services/searchText.ts` (new) | Matching names, moved out of `searchSuggestions.ts` so both use the same. |
| `backend/services/searchSuggestions.ts`, `controllers/searchController.ts`, `app.ts` | Adds them to the answers and leaves out repeats. |
| `backend/services/boosts.ts` | Two small functions shared with it; nothing else changed. |
| `frontend/src/components/navbar/SearchBox.tsx`, `searchBox.css`, `utils/searchBox.ts`, `frontApisRoute/search.ts` | Shows and counts them. |
| `frontend/src/utils/boostCounts.ts`, `hooks/useBoostCount.ts`, `components/navbar/useSellerLink.ts`, `common/CountedBoost.tsx` | A seller's own boosts aren't counted. |
| `frontend/src/utils/boostPlaces.ts`, `boostPackages.ts`, `pages/admin/BoostPlacePicker.tsx`, `BoostPackageDialog.tsx`, `pages/sellerCenter/SellerWelcome.tsx` | The words and the picture. |
| `backend/tests/search-suggestions.test.ts`, `product-boosts.test.ts`, `frontend/tests/boost-counts.test.ts`, `boost-packages.test.ts`, `search-box.test.ts` | Tests. |

## Product pages, vendor searches and no repeats (built 2026-12-23)

Last of the five steps. Two new places, which nobody has until the Super Admin ticks them in a package; older packages and
boosts never get them.

| Place | Saved as | What is shown |
| --- | --- | --- |
| Product pages | `detail` | At most one product, first in "You may also like": boosted, in stock, of the same category, never the one on the page. |
| Vendor searches | `vendorsearch` | Up to two stores in "Sponsored stores" above the results, only when their name matches. First page, not filtered or sorted. |

- **Search results** now show at most two sponsored products (four before). The server decides, whatever the page asks for.
- **No repeats on a page:** a product or store shown as Sponsored is left out of the lists below it, on category pages,
  searches, product pages and the Vendors page (also its Featured vendors). That page may then show a few fewer; the total
  still counts it. When nothing else is left, the page says so. On a later page it is in its normal place.
- **A seller's own store page** has no paid products or stores of others in it. The search box in the header is the same on every page.
- If the paid ones can't be read, the pages show their normal lists.
- Seen and opened are counted like the other places, and turns change every 10 minutes.

| Address | What it answers |
| --- | --- |
| `GET /api/home/sponsored?category=&beside=<product ID>` | At most one product for that product's page. Kept by the CDN for 30 seconds. |
| `GET /api/home/sponsored-stores?q=` | Up to two stores for that vendor search. Never kept. |

| File | What it does |
| --- | --- |
| `backend/config/boostPlaces.ts` | The new places. |
| `backend/services/boosts.ts`, `controllers/boostController.ts` | Finds them, and the limit of two in searches. |
| `frontend/src/components/product/ProductShelves.tsx` | The one on product pages. |
| `frontend/src/pages/VendorDirectory.tsx`, `Product.tsx`, `components/landing/SponsoredRow.tsx` | Vendor searches, and leaving out repeats. |
| `frontend/src/utils/sponsoredPlaces.ts`, `frontApisRoute/boosts.ts` | When and what to ask for. |
| `frontend/src/utils/boostPlaces.ts`, `boostPackages.ts`, `boostCounts.ts`, `pages/admin/BoostPlacePicker.tsx`, `pages/sellerCenter/SellerWelcome.tsx` | The words and the pictures. |
| `backend/tests/product-boosts.test.ts`, `frontend/tests/sponsored-places.test.ts` | Tests. |

No new field, index, collection, migration, package or variable: the saved `places` and the daily counts accept two more
values.

## The public page with all the plans (built 2026-12-26)
`/promote` shows every advertising plan in three tabs: Product Boost, Store Boost and Brand Advertising
(BRAND_ADVERTISING.md). Files: `frontend/src/pages/promote/`; the rules are in `planRules.ts`.
- The boost packages come from `GET /api/home/boost-plans`: public, only packages a seller could buy now, kept 30 seconds.
- Nothing is bought there. "Choose plan" opens the seller's own Boosts page with `?plan=`, which opens the usual payment
  window; the server checks everything as before. A seller with several stores picks the store first. Signed out, the
  sellers' sign-in comes back to the plans.
- Left out: monthly payments and a length the seller types in (packages have fixed days), and "Most Popular".

## Left out on purpose

Orders or sales credited to a boost, paying per view or click, and bidding.
