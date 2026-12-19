# GreenFarm Phase 11: Multi-vendor cart and checkout

> **Replaced:** the combined checkout described here was replaced by one checkout per seller (`/checkout/<seller-slug>`, one order each, no receipts for new orders). See [MARKETPLACE_VENDOR_CHECKOUT.md](MARKETPLACE_VENDOR_CHECKOUT.md). The multi-seller basket, seller pickup locations and the `MARKETPLACE_CHECKOUT` switch described below still apply, and receipts from the combined checkout stay readable.

Phase 11 lets one basket hold products from several sellers. The customer can check out everything at once or one seller at a time. **Each seller gets its own separate order:** Vendor A receives only the items bought from Vendor A, and Vendor B receives only Vendor B's items. Neither sees the other's order, the customer's full purchase or the full total. The customer sees the whole purchase on one page.

Payment stays cash on delivery. There are no online payments, escrow, commission or automatic seller payouts.

The phase was built in two steps:

| Step | What | Merged |
| --- | --- | --- |
| 1 | Multi-vendor cart, quote and checkout on the server, behind a switch | #23 |
| 2 | Storefront cart and checkout, customer checkout page, rider and admin pickup locations, and this document | this change |

## Turning it on

Independent sellers' listings can be bought only when the server setting `MARKETPLACE_CHECKOUT=on` is set (on Vercel: Project → Settings → Environment Variables, then redeploy).

- **Off (the default):** customers can buy GreenFarm's own catalogue only, exactly as before. Independent listings show "Online checkout unavailable".
- **On:** any listing customers can see, from a seller that is approved and open for orders, can be bought.

**Before switching it on, check that every active seller has its pickup address filled in.** Sellers enter it in the Seller Center application. Riders and the admin use it to collect seller orders; without it, the rider's screen says "Ask the seller for their address".

## What changed

### For shoppers
- **The basket groups items by seller.** Each seller shows:
  - its subtotal and its own delivery fee, which is free when that seller's items come to more than GH₵250;
  - a **Check out this seller only** link.
- **The basket summary** shows the server's delivery, tax and estimated total.
- **Checkout** shows each seller's items, delivery fee and "Pay this rider" amount. A single **Place order** creates one order per seller.
  - Checking out one seller (`/checkout?seller=<slug>`) leaves the other sellers' items in the basket.
- **Confirmation:** after placing an order from several sellers, the customer lands on the order's checkout page (`/my-orders/checkout/:id`). It shows:
  - every seller's order, with its status and "Pay this rider" amount;
  - a link to track each delivery;
  - **Cancel the rest**, which cancels every part that hasn't been packed yet.
- **My Orders** groups the seller orders of one checkout under the checkout's number, and each card names its seller.
- **Order tracking** names the seller and links back to the whole checkout.
- **"Send your own rider"** is offered for GreenFarm's own orders only.
- **One receipt email** covers the whole checkout. It lists each seller's items and what to pay each rider.
- **Product pages and cards** show "In stock" for independent sellers, not a count. The cart's quantity limit comes from the server.

### For sellers
- A seller receives **only its own order**: its items and its order number, plus the customer's first name and area (unchanged since Phase 9). It never sees the other sellers in the same checkout or the full total.
- A seller is notified once per order, and confirms and packs it in the Seller Center as before.

### For riders and the admin
- **Riders:** the delivery card and the delivery details page show **Collect from \<seller\>**, with:
  - the seller's pickup address and GhanaPost GPS;
  - the seller's directions;
  - a call button;
  - a maps link.

  This appears only while the delivery is the rider's current work. GreenFarm's own orders leave the GreenFarm store as before.
- **Admin:** the order window shows the seller's **Collect from** block, and the admin gets one "New customer order" alert per seller order.

## Design decisions and trade-offs

**Prices, totals and sellers**
- **The server is the only authority.** The browser sends product IDs and quantities only. Each line's seller is the `vendorId` stored on the product. Prices, stock, availability and seller status are read from the database while the checkout transaction runs. Any price, total or vendor ID the browser sends is ignored, and the tests send fake ones.
- **Delivery fee and tax are per seller order.** Each seller's part is picked up and delivered separately, so each has its own GH₵23 fee (free over GH₵250 for that seller) and 10% tax. The customer's total is exactly the sum of the parts, with no splitting or rounding drift.

**Placing the order**
- **All or nothing.** If any seller's part has a problem (sold out, not enough stock, seller closed), the whole checkout stops before any stock moves, and the server lists the problems by product. A customer never gets half an order by surprise.
- **Every checkout gets a receipt**, even one with only GreenFarm items. A checkout is one `CustomerOrder` (the receipt) plus one `Order` per seller. Orders placed before Phase 11 have no receipt and keep working everywhere.
- **Placing it twice is safe.** The `Idempotency-Key` lives on the receipt. A repeated or simultaneous second send returns the first checkout instead of placing another, including when the second send runs out of stock first.

**Limits and riders**
- **The waiting limit counts checkouts.** A customer may have 3 checkouts waiting for confirmation, however many sellers each one has.
- **Independent sellers' stock stays private.** Public pages still only say in stock or not. The cart and quotes show at most 20 (the per-order limit), which is what a customer needs to see "only N available".
- **Own-rider pickup is GreenFarm-only.** An unknown rider never learns an independent seller's private location; GreenFarm riders collect seller orders.

**Rollout**
- **The switch.** The code is live but off, so independent sellers can be opened for online sales when you're ready, with no new deployment.

## API

| Method and path | Who | What |
| --- | --- | --- |
| `GET /api/cart` (and every cart change) | customer | Adds `groups` (each seller's product IDs and totals), `totals`, and per line `maxQuantity` and `lineTotal` |
| `POST /api/orders/quote` | anyone, rate limited | Adds `groups` (each seller's items, problems and totals); the flat fields are the sums |
| `POST /api/orders` | customer | Places the checkout; returns `order` (the first seller order, for older pages) and `checkout` (the receipt and every seller order). 409 with `problems` when anything can't be bought |
| `GET /api/orders/checkouts/:id` | the customer who placed it | The receipt and its seller orders |
| `POST /api/orders/checkouts/:id/cancel` | the customer who placed it | Cancels every part still Order Placed or Confirmed; 409 when none can be cancelled |
| `PUT /api/orders/:id/pickup` | customer | Now refused (409) for independent sellers' orders |
| `GET /api/delivery/deliveries`, `/:id` | the assigned rider | Each current delivery's `order.pickup` |
| `GET /api/admin/orders/:id` | admin | `pickupFrom` for independent sellers' orders |

## Data changes

- **No migration, and nothing deleted.**
- **New records:** each new checkout writes one `CustomerOrder` plus its seller `Order`s. Both collections and their indexes already existed (Phase 3).
- **Cart:** placing an order now removes only the purchased lines, not the whole cart.
- **New setting:** `MARKETPLACE_CHECKOUT` (in `backend/.env.example`).

## Security boundary

- **Customers:** every order and checkout read or change is filtered by the signed-in customer. Another customer's checkout looks like one that doesn't exist.
- **Ownership is checked twice.** Each seller's part is priced and reserved within that seller's own data. When each seller order is saved, the order model re-checks that:
  - every line is an available listing owned by that seller;
  - the seller is open;
  - the receipt belongs to the same customer.
- **Sellers are locked during checkout.** Independent sellers are locked while their stock is reserved, so a suspension can't cross a checkout. GreenFarm doesn't need the lock, so its checkouts don't queue behind each other.
- **Sellers never receive customer contact details or other sellers' data.** Seller pickup locations go only to the assigned rider (current work only) and to the admin.

## Verification

- **Backend:** 234 tests pass, including `tests/multi-vendor-checkout.test.ts` (12 tests). They cover:
  - grouping and per-seller pricing;
  - client prices and vendor IDs being ignored;
  - all-or-nothing behaviour and a closed seller;
  - repeated and simultaneous sends, and a race for the last unit;
  - the waiting limit;
  - each seller's notices and the single receipt email;
  - cancelling one part or the rest;
  - own-rider pickup being GreenFarm-only;
  - one-seller checkout keeping the rest of the cart;
  - rider and admin pickup locations;
  - the switch turned off.
- **Frontend:** the type check and lint are clean. 79 tests pass, including `tests/seller-groups.test.ts`.
- **Browser check** against a temporary in-memory database with GreenFarm and two sellers, covering:
  - the basket on desktop and phone, and the checkout and review steps;
  - one-seller checkout, and an unknown seller;
  - placing a three-seller order;
  - My Orders, the checkout page, and order tracking;
  - the rider dashboard and delivery details;
  - the admin order window.

## Not in this phase

- Online payments, escrow, commission and seller payouts.
- Coupons, and delivery zones or fees set by each seller.
- Splitting one seller's items across several deliveries.
- Customers sending their own rider to an independent seller.
