# GreenFarm Phase 12: Order management and inventory integrity

Phase 12 tightens the order system that already exists. It doesn't add a new order structure.
- **Status changes:** every change, by anyone, is now checked against one table of allowed moves.
- **Stock:** goes back exactly once when an order is cancelled.
- **Repeats:** pressing the same button twice is safe.
- **Prices and amounts:** fixed once an order is placed.
- **New fields:** orders carry a payment status, and old multi-seller receipts carry an overall status.

There's no migration, no new package, and nothing in the database is rewritten.

## Purchases, seller orders and receipts

Since the independent vendor checkout, **each checkout buys from one seller and creates one `Order`**. That order is both the customer's purchase and the seller's order:

| What the spec asks for | Where it is on `Order` |
| --- | --- |
| Customer identity | `user`, plus a `customer` copy (name, email, phone) |
| Order reference | `number`, e.g. `#D67DAC12` |
| Vendor identity | `vendorId`, plus `vendorSnapshot` (name and slug at the time) |
| Items with their prices at the time | `items` (product, name, image, unit, price, quantity) |
| Vendor subtotal and overall amount | `subtotal`, `deliveryFee`, `tax`, `total` |
| Delivery address and delivery information | `shippingAddress`, `deliveryInstructions`, `fulfilment`, `deliveryPartner`, `deliveryStatus` |
| Payment method and payment status | `paymentMethod` (cash), `isPaid`, `paidAt`; `paymentStatus` in every response |
| Fulfilment status | `status` and `statusHistory` |

**Parent orders** exist only as receipts from Phase 11's combined checkout (`CustomerOrder`), which held one order per seller. None are created any more. Each one shows an **overall status worked out from its seller orders** whenever it is read. Nothing is stored, so it can't go out of date.

| Seller orders on the receipt | Overall status |
| --- | --- |
| Any order still open (not delivered or cancelled) | **In progress**, e.g. "1 of 2 delivered" |
| All finished, all delivered | **Completed** |
| All finished, some delivered, some cancelled | **Partly completed** |
| All cancelled | **Cancelled** |

Receipt payment follows the same idea:
- **void:** nothing is left to pay for;
- **paid:** every order that wasn't cancelled is paid;
- **partly paid:** some of them are;
- **unpaid:** none are.

Receipts handle one seller's order being delivered while another is still being prepared or was cancelled, because each seller order keeps its own status, rider and payment.

## Status changes

`ORDER_TRANSITIONS` in `backend/models/Order.ts` is the one list of allowed moves. `setStatus` in `backend/services/orders.ts` checks it on every change and answers **409** when the move isn't allowed. Each workflow passes who is acting:

| From | To | Who |
| --- | --- | --- |
| Order Placed | Confirmed | seller, staff |
| Order Placed | Cancelled | customer, seller, staff, automatic (not confirmed in time) |
| Confirmed | Packed (sellers see "Ready for pickup") | seller, staff |
| Confirmed | Assigned | staff assign a rider |
| Confirmed | Delivered | staff hand over to the customer's own rider, after checking the code |
| Confirmed | Cancelled | customer, seller, staff |
| Packed | Assigned | staff assign a rider |
| Packed | Delivered | staff hand over to the customer's own rider |
| Packed | Cancelled | seller (only if no rider has it), staff |
| Assigned | Out for Delivery | rider picks it up |
| Assigned | Packed | rider declines (back to staff) |
| Assigned | Cancelled | staff (also closes the rider's assignment) |
| Out for Delivery | Delivered | rider, with the customer's code |
| Out for Delivery | Packed | delivery failed (back to staff) |
| Out for Delivery | Assigned | staff reassign another rider |
| Out for Delivery | Cancelled | staff |
| Delivered, Cancelled | none | final |

**What changed for staff:** the admin order window used to offer any of Order Placed, Confirmed, Packed and Cancelled, including **moving backwards**. For example, Packed → Order Placed was allowed. That also put the order back in line for the automatic cancel, which counts from when the order was placed.
- Staff now move an order **forward one step at a time** (no skipping straight from Order Placed to Packed), or cancel it.
- The order detail API sends `statusOptions`, the current status plus the allowed next steps, and the menu offers only those.
- The server checks every change again.

**Payment status** (`paymentStatus`, worked out in every order response and the seller's order detail):
- **unpaid** until the cash is collected;
- **paid** once it is: a rider delivers it with the code, or staff hand it over to the customer's own rider;
- **void** for an order cancelled before payment.

## Inventory and concurrency: every mechanism

### Transactions

Every write that depends on another write runs in one MongoDB transaction (`transaction()` in `services/orders.ts`). If anything fails, all of it is undone. Mongoose retries the whole transaction on a transient error such as a write conflict, and each step re-reads what it changes inside the transaction. Order emails are queued during the transaction and sent only after it commits, so a rolled-back order never sends one.

| Operation | What happens together |
| --- | --- |
| **Place a seller's order** (`POST /api/checkout/:vendorSlug/orders`, and the older `POST /api/orders`) | Waiting-limit check, address, seller's cart lines, prices, delivery rate, total check, stock reservation, the new order, removing the bought cart lines, notifications |
| **Customer cancels an order** | Status change, stock put back, notifications |
| **Customer cancels the rest of an old receipt** | The same for every part still cancellable |
| **Seller confirms, packs or cancels** | Seller lock, status change, stock put back if cancelled, the seller's activity log, the customer's notice |
| **Staff change the status** | Status change, closing an open rider assignment if cancelled, stock put back if cancelled, audit entry, notices |
| **Staff assign or reassign a rider** | Closes the old assignment, creates the new one, updates the order, notifies the riders and the customer |
| **Rider updates a delivery** (accept, pick up, on the way, delivered, declined, failed) | The assignment and its order together, payment recorded on delivery, notices |
| **Staff hand over to the customer's own rider** | Code check, Delivered and paid, audit entry, notices |
| **Customer sends their own rider, or switches back** | The order change and the staff notice |
| **Automatic cancel** (every 15 minutes) | One transaction per expired order: re-read it (it may have just been confirmed), cancel, put stock back, notices |

### Conditional updates

| Where | Update | What it prevents |
| --- | --- | --- |
| `reserveStock` | `findOneAndUpdate({_id, stock: {$gte: quantity}, …listing available}, {$inc: {stock: -quantity}})` for each line | **Overselling.** The check and the decrement are one database operation, so two buyers can never both take the last unit, and stock never goes below zero. If any line fails, the transaction undoes the lines already reserved. |
| `restoreStock` (Phase 12) | First `findOneAndUpdate({_id, status: 'Cancelled', stockRestored: {$ne: true}}, {$set: {stockRestored: true}})`, then one `$inc` per item | **Restocking twice.** Only the request that flips the flag adds stock back. A repeated cancel, a racing cancel or a retry finds nothing to claim and returns. |
| Cart after an order | `$pull` the bought products, guarded by the cart's version (`__v`) | **Losing basket changes made during checkout** (409 `cart_changed`). |
| Rider live location | `updateOne` matching the order, its current assignment, rider and stage | **An old rider's location overwriting the new rider's** after a reassignment. |
| Seller lock (`lockSellingVendor`, `lockApprovedVendor`) | `$inc: {commerceRevision: 1}` on the seller's record, inside the transaction | **A seller being suspended in the middle of a checkout or a fulfilment change.** Both transactions write the same seller record, so they run one after the other. |

### Unique indexes and idempotency

| Protection | How |
| --- | --- |
| **Duplicate checkout** | The storefront sends an `Idempotency-Key`. It is saved on the order (`checkoutKey`) under a unique index on `{user, checkoutKey}`, with a fingerprint of the request. The same key and request returns the first order. The same key with a different request gets 422. A simultaneous duplicate loses at the unique index and is answered with the winner's order. |
| **Old receipts** | Unique `{user, checkoutKey}` on `CustomerOrder`, and unique `{parentOrderId, vendorId}` on orders, so one receipt can never hold two orders for the same seller. |
| **Repeated actions** (Phase 12) | Return the current state with 200 and change nothing: the customer's cancel and "cancel the rest", every rider step, decline, failure and delivery, and staff hand-over. Seller and staff status changes already worked this way. |

### Conflicting status changes

Two people may change the same order at once, for example the customer cancels while the seller confirms. Both run in transactions that write the same order document. MongoDB lets the first commit and rejects the second with a write conflict. Mongoose retries the second, which re-reads the order, sees its new status, and either does nothing (it's already in that state) or is refused by the status rules. Stock is put back once, because of the `stockRestored` claim above.

### Prices stay as they were

An order copies each product's name, picture, unit, price and quantity when it is placed. In Phase 12 these fields became **immutable** in the database model, along with the order's amounts and payment method:
- a later product price change doesn't touch earlier orders;
- no screen, script or bug can rewrite what was charged. Mongoose ignores changes to these fields on saves and updates, including a change to one item such as `items.0.price`.

### Sellers stay in their own orders

Every seller query goes through `vendorData(vendorId).where(...)`, which adds the seller ID taken from the signed-in membership. Another seller's order looks like it doesn't exist (404). When an order is saved, the model re-checks that every line is a listing owned by that order's seller.

## Changes in this phase

**Backend**
- `models/Order.ts`:
  - `ORDER_TRANSITIONS`, `canTransition`, `statusesAllowing` and `paymentStatus`;
  - items, amounts and payment method made immutable.
- `services/orders.ts`:
  - `setStatus` takes who is acting and checks the table;
  - `restoreStock` claims the flag first and returns whether it restocked;
  - `present` adds `paymentStatus`;
  - new `receiptStatus`.
- `services/delivery.ts`: rider and staff moves pass their role to `setStatus`.
- `services/checkout.ts`: old receipts carry `status`, `paymentStatus` and `progress`.
- `controllers/orderController.ts`: the customer's cancels use the table and are idempotent.
- `controllers/vendorOrdersController.ts`: uses the table; the order detail adds `paymentStatus`.
- `controllers/adminOrderController.ts`: forward one step or cancel only, `statusOptions` in the detail, idempotent hand-over.
- `controllers/deliveryController.ts`: repeated rider actions return the delivery unchanged.

**Frontend**
- The admin order window's status menu uses the server's `statusOptions`.
- The old receipt page shows its overall status and progress.
- New `receiptSummary` helper.
- The unused frontend `MANAGEMENT_STATUSES` list is removed.

**Tests**
- New `backend/tests/order-integrity.test.ts` (8 tests).
- Existing tests that expected 409 for a repeated action now expect 200 with nothing changed.
- New frontend test for `receiptSummary`.

## Verification

- **Backend:** type check clean, **246 tests pass**. `order-integrity.test.ts` covers:
  - the status table for every role, with nothing leaving Delivered or Cancelled and backward moves only where a delivery returns to staff;
  - `setStatus` refusing a disallowed move;
  - staff moving forward one step at a time, being refused going back, and `statusOptions` at each step;
  - a seller unable to skip or reverse a step or touch another seller's order;
  - three cancels at the same moment (customer twice, plus staff), and a seller cancel racing a customer cancel, both restocking exactly once, and a manual second restore doing nothing;
  - a transaction failing after reserving stock leaving stock untouched;
  - a two-line reservation where the second line fails putting the first back;
  - five checkouts racing for the last unit: one order, stock at zero;
  - a product price change, and direct writes to items and amounts, leaving the order as placed. I checked that this test fails without the immutable fields;
  - payment status unpaid → paid (hand-over), and void when cancelled;
  - the receipt status rules.
- **Frontend:** type check and lint clean, **81 tests pass**.
- **Browser check** against a temporary in-memory database:
  - the admin order window offers only Confirmed, Packed and Cancelled for a confirmed order;
  - an old receipt shows "Partly completed · 1 of 2 delivered · 1 cancelled" on desktop and phone;
  - no console errors.

## Known limitations

- **Staff can no longer move an order backwards.** An order confirmed or packed by mistake can be cancelled, not reopened.
- **Seller and staff cancels after packing still return the stock.** This assumes the goods are back on the shelf. A staff cancel while a rider has the order also restocks, on the same assumption.
- **The rider's "delivered" repeat returns the delivery without checking the code again.** The delivery is already closed, and only that rider can see it.
- **Cash only.** Payment status comes from `isPaid`. Online payments would need their own payment records.
