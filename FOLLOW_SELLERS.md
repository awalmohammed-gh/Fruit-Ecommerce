# Following stores, seller scores and new-product notices

Branch `feature/follow-sellers`. Shoppers can follow a store from the product page's "Sold by" card or the store page,
see every store's seller score (quality, customer rating, shipping speed), and choose to get a notification when a
store they follow adds a product. Nothing installed. No existing index changed.

## What shoppers and sellers see

- **Product page, "Sold by" card.** A Follow button next to "Visit store", and three figures: Seller score, Followers
  and Products. Under them, a row for each measure: Quality (bar, percentage and a word such as "Excellent"), Customer
  rating (stars and the number of reviews) and Shipping speed ("Ready within an hour", "Ready in about 3 hours"). A
  "How is this worked out?" note opens to explain the figures in plain words.
- **Since 2026-12-22 the card's rows are a "Seller performance" list in words** (SellerPerformance.tsx): Shipping speed,
  Quality score, Customer rating and Cancellation rate, such as "Shipping speed: Excellent". A row with nothing to go on
  says "Not rated yet". The store page and the seller's Home page keep the bars and figures.
- **Store page.** The seller score and "N followers" in the cover, a Follow button, and the same score rows on the
  About tab under "How this store is doing".
- **Signed out.** Pressing Follow goes to sign-in. After signing in the shopper comes back to the same page and the
  store is followed for them.
- **After following.** A small box asks "Get a notification when {store} adds new products?" with "Turn on" and "Not
  now". Turn on sets the new switch in Notification settings. Nothing is turned on without the shopper's press.
- **Stores you follow** (`/following`). A new page in the customer account (account menu and the account side menu):
  each store with its logo, follower count, "Visit store" and "Unfollow". If the notification switch is off, a note
  offers to turn it on.
- **Notification settings.** A new switch: "New products from stores you follow". **Off for every customer until they
  turn it on**, existing customers included.
- **Seller's Home page.** A panel "How shoppers see your store": the seller's score, follower count, the same rows,
  and tips on raising each measure.
- **New seller.** A store with fewer than 5 finished orders in the last 90 days shows "New seller" instead of a score,
  so one bad order cannot brand a new store.

## How the scores are worked out

From the store's orders placed in the last 90 days (at most the latest 2,000):

| Measure | What it is | Score |
| --- | --- | --- |
| Quality | Of finished orders, the share delivered without a refund the seller paid. Orders the seller cancelled, or that were cancelled for not being confirmed in time, count against it. Orders the customer or GreenFarm cancelled don't count either way. | 0 to 100% |
| Shipping speed | The middle (median) time from order placed to packed, for delivered orders. Only the seller's part, not the rider's trip. Pre-orders left out, since they wait for goods on purpose. | within 2 h = 100, 4 h = 90, 8 h = 80, 24 h = 65, 48 h = 45, longer = 25 |
| Customer rating | The average stars of the store's product reviews (the figure already shown before). | stars × 20 |
| Cancellation rate | Of finished orders, the share the seller cancelled or didn't confirm in time. Shown beside the others, and not part of the seller score, because Quality already counts those orders. | up to 2% Excellent, 5% Very good, 10% Good, 20% Fair, more Needs work |
| **Seller score** | The average of the measures the store has. | 0 to 100% |

Orders placed by the store's own active team (owner or staff, with their customer account) are left out of every
measure, and the team can't review the store's products (security audit GF-08). The home page's Popular row leaves
those orders out too.

**Cost.**
- The figures come from one aggregate on Order's existing `{vendorId, createdAt}` index, plus one Refund lookup on its
  existing `{order}` index.
- They are saved in the new VendorStanding collection, and page views only read the saved copy.
- They are worked out again after one of the store's orders is delivered or cancelled. That happens after the order is
  saved, never inside the customer's or rider's request.
- They are also worked out again in the background when someone views figures older than a day.
- A store never measured before is measured once on its first view.

## New-product notices: the rules

- Only products **created from now on** can be announced. They are marked `followersNotice: "waiting"` when created.
  Products that already exist have no mark and are never announced, so turning this on sends nothing for old listings.
- A product is announced the first time it is actually live in the shop: approved (if moderation is on), and its store
  is open and shown. That can be right after it is created, after it is approved, or after an edit makes it live.
- Each product is announced **once**. The mark is switched from "waiting" to "sent" in one atomic database update, so
  two servers cannot both send it.
- **At most one announcement per store every 6 hours.** A product that falls inside the gap is marked sent and not
  announced, so a seller adding 30 products sends at most one notice.
- Only followers whose account is active **and** who turned on the switch get it. The notice says "New from {store}:
  {product} is now in {store}'s store. Take a look." and links to the product. It shows in the bell, and as a phone
  notification for customers who have push on.
- Followers are read 500 at a time and the notices saved 500 at a time, after the product is saved, in the
  background. A seller never waits for them.
- Store sales (discounts) are **not** announced. That was left out, as agreed.

## Limits and protection

- A customer can follow up to 500 stores.
- Follow and unfollow are limited to 60 changes per 15 minutes per account.
- Only stores the shop shows can be followed. A store hidden later can still be unfollowed.
- Following twice, or two taps at once, never counts twice.
- The follower count never goes below 0.
- Only signed-in customers can follow. `/following` is kept out of search engines (robots.txt and noindex), like the
  other account pages.

## Database changes (please check before merging)

**Two new collections.** Both are listed in `prepareDatabase`, so they and their indexes are created at start-up:

- **VendorFollow**: one document per customer and store followed: `{ user, vendorId, createdAt }`.
- **VendorStanding**: one document per store, its `_id` the store's id: `{ followers, performance, announcedAt }`.
  It is kept apart from the Vendor document on purpose. Writing scores and counts to Vendor would change its
  `updatedAt` and wake the live updates on every seller screen.

**New indexes**, both on the new VendorFollow collection. No existing index is changed or removed.

- `{ user: 1, vendorId: 1 }` **unique**: "do I follow this store?", "my stores", and no double follows.
- `{ vendorId: 1, _id: 1 }`: a store's followers, page by page, for announcements.

VendorStanding needs no index besides `_id`.

**New fields on existing collections.** No migration, nothing rewritten:

- **Product `followersNotice`** (`"waiting"` or `"sent"`): hidden from every product read (`select: false`). It is
  set only on products created from now on, so existing products are left as they are.
- **User `preferences.notifications.followedStores`** (true/false), **default false**. Existing customers read as
  off.

## What changed, file by file

### Backend: new files

**backend/models/VendorFollow.ts**
- The follow record: which customer follows which store, and since when.
- Holds the two new indexes above.

**backend/models/VendorStanding.ts**
- Each store's saved figures: follower count, the measured performance (finished orders, good orders, orders timed,
  middle hours to packed, when measured) and when its followers were last told about a product.

**backend/services/vendorStanding.ts**
- `measureStanding` works out the figures from the orders (read-only).
- `refreshStanding` saves them.
- `queueStandingRefresh` runs a refresh after an order's transaction commits.
- `publicStanding` turns the saved figures into what shoppers see (scores, "New seller").
- `standingOf` reads the saved figures for a page, measuring first if never measured, and refreshing in the
  background when older than a day.
- Background refreshes run at most one at a time per store.

**backend/services/followers.ts**
- `followState`: am I following this store, and how many followers it has.
- `follow` / `unfollow`: save or remove the follow and move the count up or down, in one transaction.
- `followedStores`: the "Stores you follow" list.
- `announceLater` / `announceNewProduct`: the new-product notice, following the rules above.
- `announcementsIdle` lets the tests wait for background notices.

**backend/controllers/followController.ts**
- The four request handlers: list my stores, my state for one store, follow, unfollow.

**backend/routes/followRoutes.ts**
- `GET /api/follows`, `GET /api/follows/:slug`, `PUT /api/follows/:slug` and `DELETE /api/follows/:slug`.
- All need a signed-in customer. The two changes carry the 60-per-15-minutes limit.

**backend/tests/follow-sellers.test.ts**
- Two tests against a temporary database:
  1. Following: signed-out refused, unknown store refused, double follow and double unfollow counted once, hidden
     stores (can't be followed, can be unfollowed), the list. The 500-store limit is not tested.
  2. Announcements: only opted-in, active followers; once per product; the 6-hour gap; old products never announced;
     not before approval; turning the switch off hides them from the bell. Scores: new seller under 5 orders; quality with seller and customer cancellations and
     seller-paid refunds; the speed median leaving out pre-orders; and that delivering an order refreshes the score.

### Backend: changed files

- **backend/app.ts**: mounts the new routes at `/api/follows`.
- **backend/config/database.ts**: adds VendorFollow and VendorStanding to `prepareDatabase`.
- **backend/models/Product.ts**: the hidden `followersNotice` field.
- **backend/models/User.ts**: the `followedStores` switch, default false.
- **backend/controllers/customerSettingsController.ts**: lets customers save the new switch.
- **backend/controllers/notificationController.ts**: a customer who has not turned the switch on never sees
  "followed-store" notices in the bell, even an old one.
- **backend/services/pushDelivery.ts**: the same rule for phone notifications.
- **backend/config/pushCategories.ts**: a new customer category, "Stores you follow".
- **backend/controllers/productController.ts**:
  - marks a new product "waiting";
  - asks for an announcement after a product is created or edited, and when an admin approves it.
  - The announcement checks whether the product is live itself, so asking is harmless.
- **backend/services/orders.ts** (`setStatus`): when an order becomes Delivered or Cancelled inside a transaction, its
  store's score is refreshed after the commit. Nothing else in `setStatus` changed.
- **backend/services/publicVendors.ts**: the public store details now include `standing` (followers and scores).
  Used by the product card and the store page. This endpoint is not CDN-cached, so counts are current.
- **backend/controllers/vendorOverviewController.ts**: the seller's Home page data now includes their `standing`.
- **backend/middleware/auth.ts**: `/following` added to the customer account pages.
- **backend/services/seo.ts**: page title "Stores you follow" for `/following`.
- **backend/controllers/seoController.ts**: robots.txt now has `Disallow: /following`.
- **backend/tests/seo.test.ts**: `/following` added to the private pages the test checks.

### Frontend: new files

**frontend/src/frontApisRoute/follows.ts**
- The calls to `/api/follows`, and their types.

**frontend/src/utils/sellerStanding.ts**
- The wording shared by every screen: "1 follower" / "1,240 followers" / "12.4K followers", "Excellent" / "Very good" / "Good" /
  "Fair" / "Needs work", the colour for a score, "Ready within an hour" / "Ready in about N hours" / "Ready in about N days", and the
  plain-words explanation.

**frontend/src/hooks/useFollow.ts**
- The Follow button's logic:
  - reads my state for the store;
  - follows or unfollows;
  - sends signed-out shoppers to sign-in, remembering the store in sessionStorage, and finishes the follow when they
    return;
  - shows the "Turn on notifications?" box once, after a follow, and only if the switch is off.

**frontend/src/components/vendor/FollowButton.tsx** and **FollowButton.module.css**
- `FollowButton` shows "Follow" or "Following". Screen readers hear "Follow {store}" or "Following {store}. Press to
  unfollow".
- `FollowPrompt` is the notification question box, with a link to Notification settings once turned on.

**frontend/src/components/vendor/SellerScores.tsx** and **SellerScores.module.css**
- The three score rows, the "New seller" note, and "How is this worked out?".
- With `tips` on (seller Home page), each row also says how to raise it.

**frontend/src/pages/FollowedStores.tsx**
- The "Stores you follow" page: the list, the empty state ("You don't follow any stores yet"), Unfollow, and the
  turn-on note.

**frontend/tests/seller-standing.test.ts**
- Tests for the shared wording (counts, words, speed text).

### Frontend: changed files

- **frontend/src/frontApisRoute/vendors.ts**: the `standing` figures on store details and on the seller's Home page.
- **frontend/src/frontApisRoute/auth.ts**: the `followedStores` switch in the user's settings.
- **frontend/src/components/product/SellerCard.tsx**: the "Sold by" card. Seller score, Followers and Products
  figures; Follow next to Visit store; the question box; the score rows.
- **frontend/src/pages/product.css**: layout for the new parts of the card. Phone: stacked. Tablet: name, buttons and
  figures in one row. "Visit store" no longer wraps.
- **frontend/src/components/vendor/StoreCover.tsx**: the seller score and follower count in the store's cover, the
  Follow button and the question box.
- **frontend/src/components/vendor/StoreAbout.tsx**: "How this store is doing" on the About tab.
- **frontend/src/pages/vendor-store.css**: a white Follow button that reads on the cover picture, and the About
  tab's score box.
- **frontend/src/components/settings/PreferenceSettings.tsx**: the new switch "New products from stores you
  follow". It is off unless the saved value is exactly true.
- **frontend/src/App.tsx**: the `/following` page, loaded only when opened.
- **frontend/src/layout/CustomerAccountLayout.tsx**: "Stores you follow" in the account side menu.
- **frontend/src/components/navbar/UserMenu.tsx**: "Stores You Follow" in the account drop-down.
- **frontend/src/components/seo/SeoManager.tsx**: the page title for `/following`.
- **frontend/src/pages/seller/SellerOverview.tsx**: the "How shoppers see your store" panel on the seller's Home
  page.

## Checks run

| Check | Result |
| --- | --- |
| Backend type check | Clean |
| `follow-sellers.test.ts` | 2 of 2 passed |
| Full backend suite, one file at a time | see the hand-over message |
| Frontend type check and lint | Clean |
| Frontend tests | 224 of 224 passed |
| Production build | Succeeded |
| Browser walk-through in headless Edge | All checks passed twice in a row, no page errors (temporary copy of the site, temporary database) |

The browser walk-through covered:
- the card at 390, 1024 and 1440 pixels;
- signed-out Follow, then sign-in and the automatic follow;
- the question box, and Turn on saving the switch;
- the store page at 390 and 1440 pixels, with its follower count and score;
- the About tab and the seller's Home page;
- a new product sending "New from Accra Fresh" to the opted-in follower;
- the settings switch;
- `/following` at 390 and 1280 pixels, and Unfollow;
- no page scrolling sideways.
