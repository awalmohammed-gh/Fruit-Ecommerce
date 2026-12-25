# GreenFarm: Independent vendor checkout

> Since 2026-12-22 the basket is checked out once for every seller: see [ONE_CHECKOUT.md](ONE_CHECKOUT.md). One seller's checkout described here still works for links that open it.

The customer keeps **one basket** with items from any number of sellers, but **checks out one seller at a time**. Each checkout happens at its own page, `/checkout/<seller-slug>`, and creates **exactly one order for that seller**. Vendor A's checkout goes to Vendor A only; Vendor B's goes to Vendor B only.

This replaces the combined "check out everything" flow from Phase 11 (#23, #24). There are no more parent receipts (`CustomerOrder`) for new orders and no parent/child orders. Receipts created before this change stay readable and cancellable.

Payment stays cash on delivery. There are no online payments, escrow, commission or automatic payouts.

## Decisions taken in the audit

| Question | Decision |
| --- | --- |
| Combined checkout | Removed. New checkouts never create a `CustomerOrder`; existing receipts stay readable |
| Delivery zones | Region to region: the seller's pickup region → the customer's address region |
| Route without a rate | Costs the default fee (GH₵23). Staff can mark a route **not delivered**, which blocks checkout to it |
| Tax and free delivery | Unchanged, per order: 10% tax, free delivery when the order's items come to more than GH₵250 |
| "Packed" status | Kept in the data. Sellers see it as **Ready for pickup** |

## Turning it on

Nothing changes for customers until `MARKETPLACE_CHECKOUT=on` is set on the server (Vercel: Project → Settings → Environment Variables, then redeploy).

- **Off (the default):** only GreenFarm can be checked out (`/checkout/greenfarm`). Any other seller's checkout page answers "This seller isn't taking orders right now".
- **On:** any approved seller that is open for orders can be checked out.

Before switching it on:
- check that every active seller has its pickup address and region filled in;
- add delivery rates for the routes you serve, and mark the routes you don't serve as not delivered (Admin → Delivery Rates).

## What changed

### For shoppers
- **Basket:** each seller group ends with its subtotal and a **Checkout \<seller\>** button. The summary lists each seller's subtotal. "Check out everything" is gone.
- **Cart window:** with one seller, the button reads **Checkout \<seller\>** and opens that checkout. With several sellers it reads **Choose a seller to check out** and opens the basket.
- **`/checkout`** (no seller) sends the customer to the only seller's checkout, or to the basket when there are several. Old links of the form `/checkout?seller=<slug>` still work.
- **Seller checkout page:**
  - an "Ordering from" card with the seller's logo, item count and a "Visit shop" link;
  - a note that items from other sellers stay in the basket;
  - delivery, payment and review steps as before, priced for this seller only.
- **Delivery fee:** the fee comes from the route between the seller's pickup region and the chosen address's region. Until an address is chosen it reads "Choose an address". On a route that isn't delivered it reads "Not available", a warning explains why, and the order can't be placed.
- **After placing:** only that seller's items leave the basket. The customer lands on the order's tracking page with a thank-you banner naming the seller and the cash amount to pay the rider.
- **Emails:** the order email names the seller and says the seller will confirm it.

### For sellers
- Unchanged: a seller sees and fulfils only its own orders.
- The **Packed** status reads **Ready for pickup** on the seller's screens, and the action button reads **Mark ready for pickup**.

### For platform staff
- **Admin → Delivery Rates** (new): a table of routes with fee, status (Delivered / Not delivered) and the last change.
  - Staff with `delivery:write` can add a route or edit its fee and status. The regions of a saved route can't be changed.
  - Each route keeps its last 20 changes (fee, status, who, when), shown in the edit dialog.
  - The fee for everyone (on or off, the pricing method, the standard fee, distance prices, free delivery) is the Super Admin's alone.
  - Staff with only `delivery:read` see the table without edit buttons.

## How a checkout works

1. The browser asks for a quote: `GET /api/checkout/<slug>/quote?addressId=<id>`.
2. The server finds the seller by slug and checks that it's approved and open (and, with the switch off, that it's GreenFarm).
3. It reads **the customer's own server-side cart** and keeps only the lines whose product belongs to that seller. The browser never sends items, prices or a vendor ID.
4. It reads the address from the customer's own saved addresses, then works out the delivery fee for the route.
5. It prices the lines from the database: price, stock, listing status. It returns items, problems, subtotal, delivery fee, tax, total and the delivery status.
6. The customer reviews the total and presses **Place order**. The browser sends `POST /api/checkout/<slug>/orders` with:
   - an `Idempotency-Key` header (a new random key per review);
   - the body `{ addressId, deliveryInstructions, expectedTotal }`, where `expectedTotal` is the total the customer saw.
7. Inside one database transaction the server:
   1. checks the waiting limit (3 orders waiting for confirmation);
   2. re-reads the address and the seller's cart lines;
   3. re-prices the order and stops if anything can't be bought or delivered;
   4. stops if the new total differs from `expectedTotal`, returning the new quote;
   5. reserves stock with a conditional decrement (`stock >= quantity`);
   6. saves one `Order` for the seller. The order model re-checks that every line belongs to that seller;
   7. removes the bought products from the cart, guarded by the cart's version;
   8. queues the customer's, seller's and staff notices.
8. If any step fails, nothing is saved: no stock moves, no order, and the cart is unchanged.

## Delivery fee rules

`backend/services/deliveryFees.ts`, `deliveryFeeFor(vendorId, { region, city })`. The fee is for each different product.

The owner chooses one **pricing method** on Delivery Fee & Rates:

| Method | Fee |
| --- | --- |
| `fixed` | The standard fee, everywhere |
| `zone` (the default) | The route's own fee, otherwise the standard fee |
| `distance` | `distanceBase` + kilometres × `distancePerKm` |

A route goes from one shop, or every shop in a region, to one town or a whole region. The most exact route wins: shop to town, shop to region, region to town, region to region. With the `zone` method:

| Situation | Fee | Can order? |
| --- | --- | --- |
| Active rate for the route | The rate's fee | Yes |
| Rate marked not delivered | n/a | No: `409 delivery_unavailable` |
| No rate for the route | Default fee (GH₵23) | Yes |
| Order's items over GH₵250 | Free | Yes (if the route is delivered) |

- **Pickup region:** GreenFarm uses the store region from config (`pricing.storeRegion`, "Greater Accra"); an independent seller uses its registered `administration.region`.
- **Delivery place:** the region of the customer's chosen address, and the town when `config/towns.ts` knows the city they typed. An unknown town uses the region's routes.
- **Not delivered** stops checkout with every method.
- **Kilometres** are an estimate: the straight line between the two town centres × 1.3. No map service is used.
- **Free delivery** applies on any delivered route. It never makes an undelivered route orderable.
- **Fees** must be between GH₵0 and GH₵1,000, with at most 2 decimals.

## API

| Method and path | Who | What |
| --- | --- | --- |
| `GET /api/checkout/:vendorSlug/quote?addressId=` | customer, 300 per 15 min | That seller's lines from the customer's cart, priced, with the delivery fee to the address. `delivery` is `null` until an address is given |
| `POST /api/checkout/:vendorSlug/orders` | customer, 20 per hour (shared with `POST /api/orders`) | Places one order for that seller. Needs the `Idempotency-Key` header. `201 {order}`, or `200 {order}` for a replay |
| `GET /api/admin/delivery/rates` | staff with `delivery:read` | Every rate with its recent changes, the regions and the defaults |
| `PUT /api/admin/delivery/rates` | staff with `delivery:write`, 120 per min | Adds or updates the rate for `{seller or fromRegion, toRegion, town?, fee, active}` |
| `DELETE /api/admin/delivery/rates/:id` | staff with `delivery:write` | Takes a route off the list. Its record and history are kept |
| `PUT /api/admin/delivery/settings` | Super Admin, with the password again | The fee for everyone: on or off, the method, the standard fee, distance prices and free delivery |
| `GET /api/admin/delivery/estimate` | staff with `delivery:read` | The calculator: the fee between two places, with any of the three methods |
| `POST /api/orders` | customer | Kept for older pages. Places one seller's order; several sellers in one request → 409 "Each seller is checked out separately" |
| `POST /api/orders/quote` | anyone | Unchanged public cart quote, grouped by seller |
| `GET /api/orders/checkouts/:id`, `POST …/cancel` | the customer who placed it | Kept so receipts from the combined checkout stay readable and cancellable |

### Place-order errors

| Status and `code` | Meaning | What the page does |
| --- | --- | --- |
| 400 | No `Idempotency-Key`, or an invalid body | Shows the message |
| 404 | Unknown or closed seller, or an address that isn't the customer's | Shows the empty state or the message |
| 409 `empty` | None of this seller's items are in the basket | Back to the basket |
| 409 with `problems` | Sold out, not enough stock, listing hidden | Lists the problems per product |
| 409 `delivery_unavailable` | The route is marked not delivered | Asks for another address |
| 409 `total_changed` (+ `quote`) | The total moved since the review | Shows the new total and asks to review again. Nothing is charged |
| 409 `cart_changed` | The basket changed during the checkout | Asks to try again |
| 422 `checkout_key_reused` | The same key was sent with different details | Starts a fresh review |
| 429 | Too many requests, or too many orders waiting | Shows the message |

## Idempotency

- The key is stored on the order as `checkoutKey`. A unique partial index on `{user, checkoutKey}` makes a second order with the same key impossible, even when two requests arrive at the same moment.
- With the key, the order stores `checkoutFingerprint`: a SHA-256 of the seller, address, instructions and expected total in pesewas. It is never sent to any client.
- **Same key, same details:** the first order is returned with `200`, and nothing new is created.
- **Same key, different details:** `422 checkout_key_reused`.
- **A key used by an old combined-checkout receipt:** also `422`.
- **A simultaneous duplicate:** if the second request loses the race, the server finds the winner's order and returns it.

## Data changes

- **No migration and nothing deleted.** All changes are additive.
- **New collection `deliveryrates`**: `fromRegion`, `toRegion` (fixed once saved), `fee`, `active`, `updatedBy`, `history` (last 20), timestamps. It has a unique index on `{fromRegion, toRegion}` and optimistic concurrency, so two staff saving at once can't overwrite each other silently.
- **`orders`:**
  - new field `checkoutFingerprint` (hidden by default);
  - new indexes `{user, createdAt}` (My Orders, waiting limit) and `{vendorId, status, _id}` (seller order lists).
- **Indexes are created at start-up** by `prepareDatabase`, like the existing ones.
- **`customerorders`:** no new documents. Existing ones are kept and still read.

### Rollback
Deploy the previous commit. Orders placed through the new checkout are ordinary `Order` documents without a parent, which the earlier code already reads. The `deliveryrates` collection would just be ignored. No data has to be removed.

## Security

- **The seller comes from the URL slug, and is verified.** It is looked up in the database and must be approved and open. A vendor ID in the body, query or headers is never read.
- **Items come from the customer's own server-side cart, and their seller from the product record.** Prices, totals and stock are recalculated in the transaction. The `expectedTotal` is only compared, never charged.
- **Addresses** are looked up by ID *and* the signed-in customer, so another customer's address looks like one that doesn't exist.
- **Ownership is checked twice.** The lines are filtered and priced within the seller's own data. When the order is saved, the order model re-checks that every line is an available listing owned by that seller and that the seller is open.
- **Delivery rates** (the price of one route) can be changed only by staff whose role grants `delivery:write`, and the main delivery fee only by the Super Admin, who types the password again; both enforced by the server. Only the four known fields are read. Every change records who made it and when.
- **Sellers** still never see other sellers' orders or customer contact details.

## Performance

- A quote is a small, fixed number of indexed reads: the seller by slug, the cart, the address, the products, the vendor's region and one rate.
- The new order indexes serve My Orders, the waiting-limit count and the seller order lists.
- Independent sellers are locked only for the short stock reservation, as before.

## Verification

- **Backend:** type check clean. 238 tests pass, including `tests/vendor-checkout.test.ts` (16 tests). They cover:
  - per-seller quotes using only that seller's cart lines and the route fee to the customer's own address;
  - one order per seller, from the server cart, with client prices and vendor IDs ignored;
  - only the bought items leaving the cart;
  - a safe replay, and a reused key with other details;
  - a changed total stopping the order and keeping the cart;
  - an undelivered route stopping the order, and a route without a rate costing the default fee;
  - stock problems stopping the order before anything moves;
  - staff rate changes being validated, permission-checked and recorded;
  - seller isolation, rider and admin pickup details, the waiting limit;
  - a simultaneous duplicate and a race for the last unit;
  - the older `POST /api/orders`, old receipts staying readable, and the switch turned off.
- **Frontend:** type check and lint clean. 80 tests pass, including `tests/seller-groups.test.ts` and `tests/seller-navigation.test.ts`.
- **Browser check** against a temporary in-memory database with GreenFarm and two sellers, on desktop and phone, with no console errors. It covered:
  - the basket buttons and the `/checkout` redirects;
  - Lake Farm with a priced route (GH₵190 + GH₵30 + GH₵19 = GH₵239);
  - an undelivered route and a route on the default fee;
  - an unknown seller;
  - placing an order, with the other sellers' items left in the basket;
  - the thank-you banner and My Orders;
  - the admin rates page and edit dialog.

## Known limitations

- **The basket shows the default delivery fee as an estimate.** The exact route fee appears at checkout once an address is chosen.
- **GreenFarm's own pickup region is a config value** (`pricing.storeRegion`), not an admin setting.
- **Orders from the old combined checkout** keep their receipt pages and "Cancel the rest".
- **`POST /api/orders` stays** for compatibility, limited to one seller per request.
- **`cart_changed` is hard to reproduce in a test.** It needs the basket to change during the transaction. The guard is in place but has no dedicated test.

## Not in this change

- Online payments, escrow, commission and payouts.
- Fees set by each seller, distance-based fees, or zones smaller than a region.
- Coupons.
