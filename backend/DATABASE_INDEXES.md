<!--
  Database indexes and query performance (Phase 16). For backend developers working on GreenFarm.
  Explains how MongoDB indexes work using this app's own queries, why each index exists, what Phase 16 changed and
  measured, and how to check a new query before shipping it. Measurements come from backend/scripts/explainQueries.ts.
-->

# Database indexes and query performance

Every index in this app exists because a real request needs it. This guide explains how the indexes work, which request each one serves, and how to check a new query before it ships. All measurements below were taken with [scripts/explainQueries.ts](scripts/explainQueries.ts), which you can rerun.

## Measuring a query

```sh
cd backend
npx tsx scripts/explainQueries.ts report.md
```

The script never connects to a real database:
1. It starts a temporary in-memory MongoDB.
2. It loads realistic volumes: 20,000 products, 50,000 orders, 5,000 customers, 220 sellers (10 paused and 10 suspended) and 34,000 delivery assignments.
3. It signs in through the real API as an administrator, a seller, a shopper and a rider.
4. It calls each important endpoint twice, with MongoDB's profiler recording every database operation. Only the second, warm run is reported.

For each operation the report gives the same figures as `explain("executionStats")`:

| figure | meaning |
|---|---|
| `planSummary` | How MongoDB found the documents. `IXSCAN { … }` walked that index. `COLLSCAN` read the whole collection. `COUNT_SCAN` counted index keys without opening documents. |
| keys examined | Index entries read. |
| docs examined | Documents read. 0 means the index alone answered (a *covered* query). |
| returned | Documents sent back. |
| in-memory sort | MongoDB collected every match and sorted it in memory, because no index gave the order. |

Because the script goes through the real routes and controllers, it measures what the app actually does. To check a change, run it before and after.

**The healthy pattern:** keys examined ≈ docs examined ≈ returned, no `COLLSCAN` and no in-memory sort. When docs examined is far above returned, MongoDB is reading documents only to throw them away.

To explain a single query in `mongosh`:

```js
db.orders.find({ vendorId: ObjectId("…"), createdAt: { $gte: ISODate("2026-11-01") } })
  .sort({ createdAt: -1 }).explain("executionStats")
// Read winningPlan (IXSCAN or COLLSCAN, and any SORT stage), then executionStats:
// totalKeysExamined, totalDocsExamined, nReturned.
```

## How MongoDB indexes work

### Collection scans

Without a usable index, MongoDB reads every document in the collection (`COLLSCAN`). Before Phase 16, the admin order summary did this on every load: 50,000 documents to produce eight numbers. The cost grows with the collection, so a page that is fast at launch slows down every month. On production today (27 products, a few orders) every query looks fast. The script's volumes exist to show what production will become.

### Single-field indexes

`{ number: 1 }` on orders keeps order numbers sorted, so finding `#D67DAC12` is a short walk down a tree, not a scan. MongoDB can read a single-field index in either direction, so `{ createdAt: 1 }` serves "oldest first" and "newest first" alike.

### Compound indexes

A compound index sorts by its first field, then by the second within equal first values, and so on. Take `{ vendorId: 1, createdAt: -1 }` on orders:
- Its entries are grouped by seller, and each seller's entries run newest first.
- "This seller's orders since 1 November" is therefore one contiguous range: MongoDB jumps to the seller, walks back to 1 November and stops.

Seller analytics uses exactly this index. For 90 days it reads the 588 orders the seller received in that period, not all 2,353 of their orders.

### Field order: Equality, Sort, Range (ESR)

Order a compound index's fields like this:
1. **Equality fields:** fields the query matches to one value (`vendorId: X`, `status: 'Delivered'`).
2. **Sort fields:** the fields the results are ordered by.
3. **Range fields:** `$gt`, `$lt`, `$in` with many values, regular expressions.

The listings review queue is a clean example. It asks for listings that are `published` and `pending`, longest waiting first. Its index is `{ moderationStatus: 1, publicationStatus: 1, updatedAt: 1, _id: 1 }`: two equalities, then the sort. MongoDB jumps to "pending + published" and reads entries already in queue order, so a page of 20 reads about 20 entries. With the sort field first, MongoDB would read every listing in date order and filter as it goes. With a range before the sort, it would have to sort in memory.

**Tie-breaks count as sort fields.** The shop sorts "newest" as `{ createdAt: -1, _id: -1 }`, so that listings created in the same millisecond keep a stable order across pages. The old `{ createdAt: -1 }` index could not supply the `_id` part, so MongoDB sorted all 17,000 visible listings in memory for every page. `{ createdAt: -1, _id: -1 }` gives the whole order.

**Directions must match, or be fully reversed.** `{ category: 1, price: 1, _id: 1 }` serves `price: 1, _id: 1` read forwards and `price: -1, _id: -1` read backwards. It cannot serve `price: -1, _id: 1`. That is why "price high to low" now breaks ties with the newest ID first.

### Index prefixes

A compound index also serves every query on its leading fields (its *prefixes*):
- `{ user: 1, createdAt: -1, _id: -1 }` serves "this customer's orders" and "this customer's orders, newest first".
- `{ status: 1, createdAt: 1, vendorId: 1, total: 1 }` serves "orders in this status" and "orders in this status in this date range".

It does not serve a query on `createdAt` alone, because entries are grouped by status first. This is why Phase 16 removed the single-field `user` and `status` indexes from the Order schema: each was a prefix of a compound index, so it cost writes and storage and answered nothing new.

### Unique and partial indexes

A unique index makes MongoDB refuse a second document with the same key. This guarantee holds even when two requests race, which application code checking first cannot promise. Here:
- **`slug` on products:** unique and *partial* (`partialFilterExpression: { slug: { $type: 'string' } }`). Only documents with a slug are in the index, so older products without one don't collide on "no slug".
- **`{ user, checkoutKey }` on orders:** unique where a checkout key exists. A repeated checkout request returns the first order and never creates a second one.
- **`one_active_assignment_per_order` on delivery assignments:** unique on `order` where `active: true`. An order can have many past assignments but only one open one.
- **`{ parentOrderId, vendorId }`:** one seller order per seller within a Phase 11 combined checkout.

A partial index is also smaller, because documents outside the filter take no space in it.

#### Indexes that hold only filled-in fields

MongoDB uses a partial index only when the question itself says it stays inside the filter. `{ slug: 'rice' }` doesn't say that the slug is text, so MongoDB went through the products one by one until it found it (a product page with 20,000 products: 5,001 read, against 2 with the type; a trip's orders: 20,000 against 1). Ask with `sameText` or `sameId` from `config/filledIndex.ts`, which add the type and change nothing about the answer. This matters when no other part of the question has an index: `{ user, checkoutKey }` is found through the customer's own orders anyway. In an `$or`, one part without an index makes the whole question read everything.

### Covered queries

When an index contains every field a query filters on and reads, MongoDB answers from the index without opening a document (docs examined: 0). The revenue figures rely on this: `{ status: 1, createdAt: 1, vendorId: 1, total: 1 }` carries `vendorId` and `total` only so that the sums can be read from index entries. The admin order summary went from reading 50,000 order documents (about 50 MB at these volumes) to reading 56,000 small index entries.

### Storage and write costs

Indexes are not free:
- **Writes:** every insert writes one entry into every index on the collection (a partial index only when the document matches its filter). Every update of an indexed field moves the entry. Orders have 12 indexes including `_id`, so placing an order writes the document plus up to 12 index entries, and every status change updates each index containing `status`.
- **Storage and memory:** indexes take disk space and, more importantly, RAM. MongoDB is fast while the indexes it uses fit in memory. The table below shows sizes at the script's volumes.

| collection | documents | data | all indexes | largest indexes |
|---|---:|---:|---:|---|
| products | 20,000 | 9.0 MB | 7.0 MB | `slug` 1.07 MB, `vendorId+createdAt+_id` 0.94 MB, `category+price+_id` 0.93 MB |
| orders | 50,000 | 50.6 MB | 16.3 MB | `status+createdAt+vendorId+total` 2.5 MB, `user+createdAt+_id` 2.3 MB, `createdAt+_id` 2.1 MB |
| deliveryassignments | 34,311 | 8.6 MB | 5.5 MB | `status+updatedAt+_id` 1.5 MB, `deliveryPartner+active+assignedAt` 1.1 MB |

So an index has to earn its place: a request that runs often and gets measurably cheaper. Phase 16 added three indexes, widened six existing ones in place of the old ones, and removed two from the Order schema.

## Public and private queries need different indexes

**Shop queries (public)** cross all sellers. They filter on what shoppers choose (category, price, on sale, search) and sort by newest, price, rating or discount. They use the catalogue indexes: `{ category, price, _id }`, `{ category, createdAt, _id }`, `{ createdAt, _id }`, `{ rating, reviewCount, _id }` and `{ discount, _id }`. Visibility (open seller, published, approved) is applied as a filter while walking those indexes.

**Seller Center queries (private)** always start with the seller's own ID, set by `vendorAuth` and never taken from the request. So their indexes start with `vendorId`:
- `{ vendorId, createdAt, _id }`: products
- `{ vendorId, _id }`: order history
- `{ vendorId, status, _id }`: orders at one stage
- `{ vendorId, createdAt }`: analytics

One seller's data is then a single range of each index, however large the marketplace gets.

Your brief suggested `vendorId + slug`, `vendorId + product status` and `vendorId + category` for products. They are not needed:
- Product slugs are unique across the marketplace.
- A seller's listings are already one range of `{ vendorId, createdAt, _id }` (400 listings for the measured seller), and status or category is filtered within that range.
- No measured request was slow without them.

Delivery queries start with the partner: `{ deliveryPartner, active, assignedAt }` and `{ deliveryPartner, status, completedAt }`.

## What Phase 16 changed

### Query changes

1. **Shop, deals, categories, campaigns and the sitemap** ([services/publicCatalogue.ts](services/publicCatalogue.ts)):
   - Before, every request joined *every* matching listing to its seller with a `$lookup`, then sorted, then kept 12.
   - Now the open sellers' IDs are read first from the small vendor registry and go into the first `$match`. MongoDB sorts and pages on the product indexes, and only the 12 listings on the page are joined.
   - Counts and category totals (`publicListingSummary`, `countPublicProducts`) skip the join entirely.
   - Who sees what is unchanged: the same eligibility rules, stock still masked for independent sellers (since 2026-12-22 every seller's exact stock is shown, see [HOME_REDESIGN.md](../HOME_REDESIGN.md)), and the `low` and `restock` stock filters and the stock sort still applied to masked stock.
2. **Admin order summary, revenue chart and platform overview sales** ([controllers/adminOrderController.ts](controllers/adminOrderController.ts), [services/platformOverview.ts](services/platformOverview.ts)):
   - Before, the summary ran `$facet` over the whole collection, and the revenue chart loaded a year of orders into the server and added them up in JavaScript.
   - Now each is one or two aggregations answered from the revenue index alone. The chart uses `$bucket`.
   - The dashboard's period figures ([services/overviewTrends.ts](services/overviewTrends.ts)) ask the same way: one pass over the same index, limited to twice the chosen period. No index was added for them.
3. **Admin Orders page and delivery assignments list:**
   - The separate total count is gone; the tab counts give it.
   - The lists name every status (`status: { $in: [...all statuses] }`), so the counts and the newest-first page come from status indexes.
   - This is exact because status is required and validated against that list.
4. **My Orders** ([controllers/orderController.ts](controllers/orderController.ts), [frontend/src/pages/MyOrders.tsx](../frontend/src/pages/MyOrders.tsx)):
   - Before, it sent every order a customer ever placed (315 KB for the test shopper's 250 orders).
   - Now it sends 20 at a time, newest first, with "Show older orders". Counts and totals come from the server.
   - Paging is by cursor (the last order's creation time and ID), so an order placed meanwhile can't make one repeat or vanish.
5. **Rider history and summary** ([controllers/deliveryController.ts](controllers/deliveryController.ts)):
   - Since 2026-12-24 history is ordered by when each delivery ended, then by ID, so deliveries that ended at the same moment never repeat or go missing between pages. It reads one rider's finished deliveries (`{ deliveryPartner, status, completedAt }` serves the days) and sorts them in memory: a few thousand at most. Before, it went by `assignedAt` with `active: false`, in index order.
   - The history page's totals ([services/riderHistory.ts](services/riderHistory.ts)) read the same index for the chosen days, then each order by its ID. No index was added.
   - The summary names the partner in every `$or` branch. Before, MongoDB read every rider's deliveries through the status index.
6. **Seller analytics:** one pass gives the daily series and the period totals, read through `{ vendorId, createdAt }`.
7. **Customer stats** (admin customers page and overview): one pass over the users instead of three counts ([services/customerCounts.ts](services/customerCounts.ts)).

`populate` calls already selected only the fields each screen shows, and list endpoints already projected their fields. Phase 16 kept both.

### Index changes

| collection | index | change | serves |
|---|---|---|---|
| products | `{ createdAt: -1, _id: -1 }` | replaces `{ createdAt: -1 }` | shop "newest" (the default), category covers, sitemap |
| products | `{ category: 1, price: 1, _id: 1 }` | replaces `{ category: 1, price: 1 }` | a category by price, both directions |
| products | `{ moderationStatus: 1, publicationStatus: 1, updatedAt: 1, _id: 1 }` | new | listings review queue and moderation tabs |
| orders | `{ status: 1, createdAt: 1, vendorId: 1, total: 1 }` | replaces `{ status: 1, createdAt: 1 }` | covered revenue figures, Orders page counts, 30-day delivery figures |
| orders | `{ createdAt: -1, _id: -1 }` | replaces `{ createdAt: -1 }` | admin Orders page, newest first |
| orders | `{ user: 1, createdAt: -1, _id: -1 }` | replaces `{ user: 1, createdAt: -1 }` | My Orders pages |
| orders | `{ vendorId: 1, createdAt: -1 }` | new | Seller Center analytics |
| orders | `user` and `status` single-field | removed from the schema | prefixes of the compound indexes above |
| deliveryassignments | `{ status: 1, updatedAt: -1, _id: -1 }` | replaces `{ status: 1, updatedAt: -1 }` | admin assignments list and counts, overview counts |
| deliveryassignments | `{ deliveryPartner: 1, status: 1, completedAt: -1 }` | new | rider summary (delivered count, delivered today, stops finished today) |
| orders | `{ updatedAt: -1 }` | new (live updates, 2026-12-21) | admins' live change mark: the newest order change, read from the index alone |
| orders | `{ vendorId: 1, updatedAt: -1 }` | new (live updates, 2026-12-21) | a seller's live change mark: their newest order change, read from the index alone |
| products | `{ updatedAt: -1 }` | new (live updates phase 2) | admins' live change mark for listings and stock, read from the index alone |
| products | `{ vendorId: 1, updatedAt: -1 }` | new (live updates phase 2) | a seller's live change mark for their listings and stock, read from the index alone |
| deliveryassignments | `{ updatedAt: -1 }` | new (live updates phase 3) | admins' live change mark for deliveries |
| deliveryassignments | `{ deliveryPartner: 1, updatedAt: -1 }` | new (live updates phase 3) | a rider's live change mark for their own deliveries |
| deliverypartners | `{ updatedAt: -1 }` | new (live updates phase 3) | admins' live change mark for rider applications and records |
| sellerapplications | `{ status: 1, updatedAt: -1 }` | new (live updates phase 3) | admins' live change mark for submitted applications (drafts left out) |
| vendors | `{ updatedAt: -1 }` | new (live updates phase 3) | admins' live change mark for seller businesses |

### Before and after

Same data, same requests, measured with the script on the code before and after Phase 16.

- **MongoDB ms** is the database's own time.
- **Request ms** is the whole HTTP request, including work the server does after MongoDB answers. The old revenue chart spent most of its 371 ms adding up orders in JavaScript.
- Timings vary by tens of milliseconds between runs. The keys and documents examined do not.

| request | docs examined before → after | request ms before → after | notes |
|---|---:|---:|---|
| Shop: all products, newest first | 35,547 → 17,675 | 2,627 → 51 | the page itself reads 28 index keys; the rest is the total count |
| Shop: all products, page 40 | 35,547 → 18,299 | 3,098 → 60 | the page reads 652 keys |
| Shop: one category by price | 3,231 → 2,269 | 204 → 34 | no in-memory sort |
| Shop: price range, in stock | 21,134 → 17,887 | 326 → 98 | no collection scan |
| Shop: search | 22,633 → 17,746 | 513 → 91 | no collection scan |
| Shop: on sale, biggest discount | 10,655 → 6,454 | 609 → 36 | |
| Deals: summary | 10,654 → 6,216 | 545 → 44 | no seller join |
| My Orders (250 orders) | 252 → 273 | 52 → 22 | 315 KB → 25 KB sent; the 273 includes the totals over every order |
| Seller: analytics, 90 days | 8,956 → 3,531 | 62 → 51 | |
| Admin: platform overview | 155,887 → 26,787 | 148 → 73 | sales read from the index alone |
| Admin: order summary | 50,000 → 0 | 273 → 60 | covered |
| Admin: revenue by month | 43,169 → 0 | 371 → 127 | added up in MongoDB, covered |
| Admin: orders, newest first | 150,011 → 26 | 57 → 60 | counts from the index (50,000 keys, no documents) |
| Admin: listings waiting for review | 38,019 → 1,011 | 63 → 36 | |
| Admin: delivery assignments | 102,961 → 43 | 50 → 45 | |
| Rider: delivery history | 3,439 → 1,501 | 42 → 30 | no in-memory sort |
| Rider: summary | 31,548 → 760 | 78 → 34 | |

Requests that were already efficient stayed the same: the seller shop page, the vendor directory, and Seller Center products, orders and overview.

### What is still linear, and when to revisit

- **The shop's total count.** "17,000 products" requires looking at each visible listing (about 40 ms at 17,000). Revisit when the catalogue reaches about 200,000 listings. Options then: cache the total for a minute, or show "10,000+" past a cap.
- **Text search** (`q` on the shop and the admin lists) uses a case-insensitive regular expression, which no regular index can serve. Fine at today's size. At scale, a text index or Atlas Search is the answer.
- **Admin customers list and stats** scan the users (5,000 documents in under 10 ms). Add `{ createdAt: -1, _id: -1 }` on users when there are around 100,000 accounts.
- **The open-seller list** that the shop reads first is a few hundred IDs. With tens of thousands of sellers it should be cached for a few seconds.
- **The vendor directory** runs one small query per seller card, by design (see `productPreviews` in [services/publicVendors.ts](services/publicVendors.ts)). Each stops after three rows.

## Production

[config/database.ts](config/database.ts) builds every schema index after the first request of each deployment (`prepareDatabase`), so the new indexes appear on production at the next deploy. On a small collection this takes a moment. MongoDB locks the collection only briefly at the start and end of a build, so reads and writes carry on meanwhile.

MongoDB never drops an index by itself. After the deploy, the replaced indexes stay on production, still costing writes, until someone removes them. **Nothing in the app drops them, and they should be removed deliberately.**

1. Check that the new indexes exist, and note the exact names of the old ones:

   ```js
   db.orders.getIndexes()
   db.products.getIndexes()
   db.deliveryassignments.getIndexes()
   ```

2. Then drop the replaced ones (their usual names):

   ```js
   db.orders.dropIndex("user_1")
   db.orders.dropIndex("status_1")
   db.orders.dropIndex("createdAt_-1")
   db.orders.dropIndex("status_1_createdAt_1")
   db.orders.dropIndex("user_1_createdAt_-1")
   db.products.dropIndex("createdAt_-1")
   db.products.dropIndex("category_1_price_1")
   db.deliveryassignments.dropIndex("status_1_updatedAt_-1")
   ```

Every query these served is served by the index that replaced it. Running queries simply re-plan.

## Selling options

Options are stored inside their product, and no index was added for them. The measured requests read the same documents as before. The low and out-of-stock filters look inside `variants`, which no index serves, but the seller index narrows the listings first: 520 documents for a seller's "needs restocking", 1,105 for GreenFarm's "out of stock". Both are in `scripts/explainQueries.ts`.

## Pre-orders

Two indexes, both on the new `stockarrivals` collection: `{ vendorId: 1, requestKey: 1 }` (unique: the same delivery is never counted twice) and `{ vendorId: 1, createdAt: -1 }` (a seller's history). A seller's waiting orders are narrowed by the existing seller index on `orders`. The administrator's list and the 15-minute check look for `variants.availability: "pre-order"`, which no index serves, so they read through the products. They have not been measured on a large catalogue.

## Rider payments

Three partial indexes on `orders`, covering only orders that have a recorded payment: `{ payment.handIn: 1, payment.partner: 1 }` (cash riders hold), `{ payment.check.state: 1, payment.at: 1 }` (mobile money to check) and `{ payment.reference: 1 }` (unique: one transaction ID pays for one order). On the new `riderhandins` collection: `{ createdAt: -1, _id: -1 }` and `{ partner: 1, createdAt: -1 }`. They have not been measured on a large collection.

## Finance

Three partial indexes on `orders`, covering only delivered orders or orders with a percentage: `{ payout: 1, vendorId: 1, paidAt: 1 }` (what each seller is owed), `{ paidAt: 1 }` (the overview of a period) and `{ commission: 1, createdAt: 1, status: 1 }` (the percentages kept, on the dashboard). The new collections have a unique index each for what must never happen twice: one open payment per seller, and one transaction ID per payment and per refund. They have not been measured on a large collection.

## Push notifications

Three indexes on the new `pushsubscriptions` collection: `{ endpoint: 1, accountType: 1 }` (unique: one record per device and account type, and the lookup every settings request makes), `{ accountType: 1, accountId: 1, updatedAt: -1 }` (the devices of the accounts a notice goes to, and broadcasts newest first, capped at 5,000) and `{ expiresAt: 1 }` with `expireAfterSeconds: 0` (MongoDB removes a device not seen for 120 days). Sending a notice reads one batch per account type, never one query per device. No existing collection gained an index. They have not been measured on a large collection. See [PUSH_NOTIFICATIONS.md](../PUSH_NOTIFICATIONS.md).

## One checkout for several sellers

Two partial indexes, covering only documents in a trip (several sellers' parts of one checkout brought by one rider): `orders { trip: 1 }` (the parts of a trip: assigning a rider, the rider's steps, the customer's and rider's trip summaries) and `momopayments { trip: 1, state: 1 }` (a mobile money request waiting for a trip, and the tries counted per trip). Orders outside a trip, which is every order placed before 2026-12-22, are not in them. No existing index changed. They have not been measured on a large collection. See [ONE_CHECKOUT.md](../ONE_CHECKOUT.md).

## Home page and Product Boosts

Five indexes on the new `productboosts` collection: `{ product: 1 }` unique where `open: true` (one waiting or running boost per product), `{ status: 1, endsAt: 1 }` (the Sponsored row reads running boosts, and ended ones are closed), `{ vendorId: 1, createdAt: -1 }` (a seller's boosts), `{ createdAt: -1 }` (the staff list) and `{ payment.reference: 1 }` unique where a reference exists (one boost per Paystack payment). Five more on `storeboosts` (Official Store adverts, added the same day in their own collection so the `productboosts` indexes are untouched): `{ vendorId: 1 }` unique where `open: true` (one per store), `{ status: 1, endsAt: 1 }`, `{ vendorId: 1, createdAt: -1 }`, `{ createdAt: -1 }` and `{ payment.reference: 1 }` unique where a reference exists. `boostsettings` and `recentviews` are read by `_id` only and have no other index. Popular Products uses the existing `orders { status, createdAt }` index and is cached for 10 minutes. No existing index changed. They have not been measured on a large collection. See [HOME_REDESIGN.md](../HOME_REDESIGN.md).

## Checklist for a new query

1. **Start from the request.** What does it filter on, what order does it want, how many rows does it return?
2. **Look for an existing index** whose fields, or a prefix of them, follow ESR for this query. Usually there is one: the seller and partner indexes cover their whole workspaces.
3. **Measure it.** Add the request to `scripts/explainQueries.ts` and run it. Look for `COLLSCAN`, in-memory sorts, and docs examined far above returned.
4. **Only then add an index.** Put a comment next to it naming the request it serves, check it isn't a prefix of an existing index (or an existing one a prefix of it), and run the script again to confirm the plan uses it.
5. **Page with an index-backed sort**, including an `_id` tie-break. Use a cursor where new rows arrive while people read, as in My Orders.
6. **Compute dashboard figures in MongoDB** (`$group`, `$bucket`, counts). Never load a collection into the server to add it up.
