# One checkout for several sellers

Since 2026-12-22. A customer who buys from several sellers checks out **once**. Every seller still receives its
own order. Parts picked up in the same region come together with **one rider**, so the customer gives **one
delivery code** and pays **once**. When the rider records the payment, every seller's order is marked Delivered
and Paid in the same step, so each seller's sales and stock records are complete.

Older orders are unchanged. One seller's own checkout (`/checkout/:vendorSlug`) is the same page with only that seller's items: "Buy now" and older links open it.

## What the customer sees

- **Basket (`/cart`)**: one list and one "Proceed to checkout" button. Since 2026-12-24 it doesn't name sellers or show
  a subtotal for each; the server still knows every product's seller. Recently Viewed and Top Selling Items are below it.
- **Checkout (`/checkout`, `pages/Checkout.tsx`)**: since 2026-12-24 one page with the shop's header and footer, instead
  of three steps: the address, the items, the payment, and a summary with one Place order button. It doesn't name
  sellers. If the goods come in several deliveries, each one is titled ("Delivery 1", "Pre-order") with what is paid when
  it arrives. If the basket has pre-ordered goods, the customer ticks a box accepting that their dates are estimates.
- **Receipt (`/my-orders/checkout/:id`)**: a "Thank you" message and how each delivery comes. Parts brought together
  say "paid with the rest of this delivery". If pre-orders were in the same checkout, a link opens their receipt.
- **Order page (`/my-orders/:id`)**: "Comes together with …" lists the other parts. The amount to pay at the door
  (including a mobile money request) is the amount still due for the whole trip.

## Rules (all enforced on the server)

| Topic | Rule |
| --- | --- |
| Prices, sellers, fees | Always read from the database. The browser sends only the address, the instructions, the total it showed (compared, never charged), the pre-order dates it accepted, and an `Idempotency-Key`. |
| Total changed | Nothing is placed; the server answers 409 `total_changed` with the new quote. |
| Stock problem, seller not open | Nothing is placed and the basket is kept (409 with the problems). |
| Double click or retry | The same key and the same request return the first receipt. The same key with a different request is refused (422). |
| Deliveries | Parts are grouped by **pickup region**: one rider per region. A seller with no known region travels alone. |
| Delivery fee | Since 2026-12-24 **every different product carries the route's fee once** (its `DeliveryRate`, or the standard fee; since 2026-12-25 the owner can also choose one fixed fee or a fee by distance), however many of it are bought: 5 bags of tomatoes are one fee, tomatoes and yam are two. The charge for each extra seller went away. |
| Cancelled part | Its products' delivery fees go with it: the customer pays only for what is delivered. |
| Free delivery | Worked out on everything in stock in the checkout (subtotal above "free delivery over"). |
| Tax | On each part's subtotal, as before. |
| Pre-orders | Placed in the same checkout on a second receipt linked to the first (`CustomerOrder.kind`/`linked`). They are delivered and paid when the goods arrive. |
| Notices | Each seller is told about its own order only. The customer gets one notice and one email for the whole checkout. All of these are sent only after the transaction commits. |
| Assigning a rider | Refused until every part of the trip is confirmed by its seller. Assigning one part gives every part to the same rider. |
| Rider steps | Accepting, declining, reporting a failure and setting off apply to the whole trip. "Picked up" is confirmed seller by seller. The rider can't set off, check the code or take payment while a part is still uncollected. |
| Payment | Cash or a typed mobile money ID covers the whole trip. Each part records its own amount; a typed ID becomes `ID`, `ID-2`, `ID-3`… because an ID can be used only once. A Paystack request asks for the trip's total and, once confirmed, pays every part. If a part was paid or cancelled in the meantime, the office is told to refund the money. |
| No code | The office finishes every part together, with one payment. The window shows the amount for the whole trip. |
| Finance | Unchanged. Payments stay per part, so cash hand-ins, office checks, commission, payouts and refunds work as before. |

## Where it lives

- `backend/services/oneCheckout.ts`: quoting (`quoteAll`) and placing (`placeAll`) the whole basket.
- `backend/services/trips.ts`: the parts of a trip, the rider's parts, references, and summaries.
- `backend/services/delivery.ts` (assigning a trip), `backend/controllers/deliveryController.ts` (the rider's
  steps), `backend/services/paystack.ts` (one request per trip).
- Routes: `GET /api/checkout/quote?addressId=` and `POST /api/checkout/orders`, both before `/:vendorSlug`, with the
  same rate limits as one seller's checkout.

## Database

These are new fields only; nothing existing was changed or removed.

- `orders.trip`, `customerorders.kind` / `linked` / `fingerprint`, and `momopayments.trip` / `orders`.
  (`deliverysettings.extraPickupFee` is no longer read since 2026-12-24.)
- `orders.payment.reference` may now be 44 characters long (it was 40) to allow the `-2` suffixes.

Two **new indexes** are built at startup by `prepareDatabase` (`createIndexes`; existing indexes are untouched):

- `orders { trip: 1 }`, partial (only orders in a trip);
- `momopayments { trip: 1, state: 1 }`, partial (only requests for a trip).

No migration is needed: older orders simply have no trip.

## Speed

Every database call is a round trip to the database (about 2 ms from Vercel, far more from a computer in Ghana), and
placing an order runs one call after another inside a transaction. So the checkout reads what it can once for the
whole basket instead of seller by seller (sellers and their pickup regions, every route's fee, which lines are
pre-orders), saves all its notices together (`noticesTogether` in `services/notifications.ts`: one counter update and
one insert), and takes stock in the right form first (`reserveStock`'s `plain` hint). Measured on a test database for
4 items from 3 sellers: placing went from 74 calls to 48, the quote from 26 to 14. After placing, the receipt opens
straight away and the basket refreshes behind it. `tests/faster-place-order.test.ts` checks that the quote's reads
don't grow again with each seller.

## Limits to know

- Independent sellers can be bought from only while `MARKETPLACE_CHECKOUT` is on.
- A customer who sends their own rider for GreenFarm's part takes that part out of the trip: it gets a code of its own,
  and the GreenFarm rider brings the rest without waiting for it. If they change their mind, it is delivered on its own.
- A refund that includes delivery gives back the whole delivery fee of that seller's order, not one product's.
- Only the Super Admin can change the delivery fee settings, with the password again. Staff with `delivery:write` set the
  price of each route.
