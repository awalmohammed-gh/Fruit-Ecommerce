# GreenFarm: pre-orders

A seller can offer goods that haven't come yet: tomatoes from the next harvest, rice on its way. Customers reserve them now, at a fixed price, and pay when they are delivered.

- **Sellers and GreenFarm staff** put a selling option on pre-order in the product form, then record what arrives on the **Pre-orders** page.
- **Customers** see when the goods are expected, accept that the date is an estimate, and follow the pre-order in My Orders.
- **Administrators** see every seller's pre-orders, are told when goods are late, and can stop a seller from taking new ones.

It builds on [selling options](PRODUCT_SELLING_OPTIONS.md), so that feature must be released first or together with this one. There is no new package and no data migration. A product without pre-order settings works exactly as before.

## The rules

| Rule | Where it is set |
| --- | --- |
| The price and the delivery fee are fixed when the customer pre-orders | Copied onto the order |
| Several pre-order items from one seller are one order, delivered together when the last of them comes | `services/preorderFulfilment.ts` |
| Goods in stock and goods on pre-order are separate orders, each with its own delivery fees (one for each product) | `services/checkout.ts` |
| A customer can cancel free of charge until the order is packed | `models/Order.ts` |
| A customer can have at most 5 pre-orders waiting, across all sellers | `config/preorderPolicy.ts` |
| When goods are late, the seller and GreenFarm are told. Nothing is cancelled automatically | `sweepPreorders` |
| Goods can be expected at most 180 days ahead, and one customer can take at most 20 of an option | `config/preorderPolicy.ts` |
| Payment is cash on delivery. There are no deposits or online payments | Not part of this feature |

## Decisions

| Decision | Why |
| --- | --- |
| Pre-order settings belong to a **selling option** | The 25kg bag can be on pre-order while the 5kg bag is in stock |
| A pre-order is an **ordinary order** with a first status, "Pre-ordered" | Packing, riders, the delivery code, emails and cancelling already work. Nothing is duplicated |
| Pre-ordered goods are **never counted as stock** | Four separate numbers are kept: the limit, places taken, goods set aside for orders, and goods not yet given out |
| Only **recorded goods** confirm a pre-order | No person or button can mark one as ready when nothing came |
| Goods go to the **oldest order first**, and an order is filled in full or not at all | Fair, and nobody gets half a delivery |
| Each opening has its own ID (`round`) | Cancelling an old pre-order can't change the numbers of a new one |
| Open or closed is **worked out from the dates** on each request | Nothing a customer sees depends on a timer |
| A waiting pre-order is **not a sale** | Revenue, best sellers and seller performance count it once its goods have come |

## How it works

### Offering a pre-order

1. In the product form, "Product availability" is set to **On pre-order** for an option. The seller gives the expected date (or a period), the closing date, how many in total and the most per customer. An opening date, a pre-order price and a note are optional.
2. `middleware/validate.ts` checks each field. `services/preorders.ts` checks that the dates and numbers fit together.
3. Once customers are waiting, the option can't be switched off, put back in stock, archived or deleted, and the total can't go below what was promised.

### Placing one

1. The basket groups pre-order lines apart from goods in stock. The product decides which is which, never the request.
2. Checkout shows the expected date and asks the customer to tick that it is an estimate.
3. The order is refused if the total or the dates changed since they were shown (409). The customer sees the new ones and decides again.
4. Places are taken with one conditional update per option, inside the order's transaction. Two customers can't take the last place.

### When goods arrive

1. The seller opens **Pre-orders → Goods arrived** and enters how many good ones came.
2. The oldest waiting orders are served first. An order whose goods are all in becomes Confirmed, and the customer is told.
3. If there aren't enough for the next order, the goods are kept aside for it. Later orders don't overtake it.
4. Once nobody is waiting, what is left goes on sale as normal stock and the option is in stock again.
5. Each recording carries an ID, so a double click or a retry is counted once.

### When the date changes, or the goods don't come

- **Change date** needs a reason. Every waiting customer gets the new date and the reason, and can cancel free of charge. Prices don't change.
- A seller who can't supply an order cancels it with a reason from a list, which the customer is told.
- Cancelling frees the place. Goods already set aside go to the next customer waiting.

## API

| Method | Route | Who | Action |
| --- | --- | --- | --- |
| GET | `/api/vendors/:slug/preorders` | Seller, `orders:read` | Options on pre-order, waiting orders, totals |
| POST | `/api/vendors/:slug/preorders/:productId/:variantId/arrivals` | Seller, `catalog:write` and `orders:write` | `{ quantity }` with an `Idempotency-Key` header |
| PATCH | `/api/vendors/:slug/preorders/:productId/:variantId/date` | Seller, `catalog:write` and `orders:write` | `{ expectedFrom, expectedTo, reason }` |
| GET | `/api/admin/preorders` | `orders:read` | Every seller's, with the page's figures, tab counts and filter choices. Filters: `owner=own`, `state` (`open`, `waiting`, `late`, `closed`), `q` (product, size, seller or listing ID), `dates` (`arrive-7`, `arrive-30`, `arrive-90`, `close-7`), `vendor`, `category`, `page`, `limit` |
| GET | `/api/admin/preorders/own` | `orders:read` | GreenFarm's own products |
| POST, PATCH | `/api/admin/preorders/:productId/:variantId/arrivals`, `/date` | `catalog:write` and `orders:write` | The same two actions, for GreenFarm's own products only |
| PATCH | `/api/admin/vendors/:vendorId/preorders` | `vendors:manage` | `{ suspended, reason }`: stop or allow a seller's new pre-orders |

Existing routes that take more:

- Product create and edit: `variants[].availability` (`in-stock`, `pre-order`, `unavailable`) and `variants[].preorder`.
- The checkout quote: `?mode=preorder`.
- Placing an order: `mode`, `acceptedTerms` and `expectedTerms`. Without `mode`, everything means goods in stock.
- A seller cancelling a pre-order: `reason` (`not-supplied`, `quality`, `shortage`, `other`).

Days are sent as `2027-01-12` and mean whole days in Ghana.

## Data

| Collection | Change |
| --- | --- |
| `products` | `variants[].availability`, and `variants[].preorder`: the dates, `limit`, `perCustomer`, `price`, `note`, `paused`, and the counts `reserved`, `allocated`, `held` |
| `orders` | Status `Pre-ordered`. `preorder`: agreed and current dates, when the terms were accepted, one line per option, and each date change. `cancelCode`: who cancelled |
| `stockarrivals` (new) | One record per delivery: option, quantity, who recorded it, request ID |
| `vendors` | `preordersSuspended`: reason, who and when |

Places left = `limit - reserved`. Still to come = `reserved - allocated`.

**Indexes:** two, both on the new `stockarrivals` collection. `{ vendorId, requestKey }` is unique and stops a delivery being counted twice. `{ vendorId, createdAt }` is a seller's history. Products and orders got none. The administrator's list and the 15-minute check look for options on pre-order without an index, so they read through the products. These were not measured on a large database; if the catalogue grows to tens of thousands of products, measure them with `backend/scripts/explainQueries.ts`.

## Security and seller isolation

- Prices, dates, limits and totals always come from the database.
- Every seller request is limited to that seller. Another seller's product or option ID gives 404.
- A seller sees a waiting customer's first name and delivery area only, as on other orders. The administrator's list shows no customers.
- Shoppers never see how many were ordered or set aside. They see the places left only when there are 10 or fewer.
- Arrivals, date changes and stopped sellers are recorded with who did it. For GreenFarm's actions, see the Audit Logs and Moderation Log.
- Changes are rate limited per account.

## Files

### Backend, new

| File | Purpose and main functions | Database |
| --- | --- | --- |
| `config/preorderPolicy.ts` | The limits and the reasons for cancelling | None |
| `models/preorderOptions.ts` | Stored fields and pure rules: `preorderState`, `sellableStock`, `isOverdue`, `expectedText` | None |
| `models/StockArrival.ts` | Goods received | Schema |
| `services/preorders.ts` | Form rules, pricing and places: `applyAvailability`, `quotePreorder`, `takePlaces` | Reads vendors, products and orders; writes products |
| `services/preorderFulfilment.ts` | `recordArrival`, `changeExpectedDate`, `catchUp`, `sweepPreorders` | Writes products, orders and arrivals, in transactions |
| `services/preorderList.ts` | `listPreorders`: the administrator's list, one status per listing, and its figures | Reads products, orders, vendors and categories |
| `services/afterCommit.ts` | Runs follow-up work once a transaction has succeeded | None |
| `controllers/preorderController.ts` | The Pre-orders pages, for sellers and administrators | Through the services |
| `tests/preorders.test.ts` | 16 tests through the real API | Temporary database |
| `tests/admin-preorders-page.test.ts` | 6 tests of the administrator's list | Temporary database |

### Backend, changed

| File | What changed |
| --- | --- |
| `models/Order.ts`, `Vendor.ts`, `productOptions.ts` | The fields above. `NOT_SALES` names the statuses no figure counts |
| `models/VendorActivity.ts`, `PlatformOperation.ts`, `ListingReport.ts` | New log entries, and "pre-order" as a reason to report a listing |
| `middleware/validate.ts` | Reads availability, pre-order fields and calendar days |
| `controllers/cartController.ts`, `checkoutController.ts`, `services/checkout.ts`, `orders.ts` | Separate pre-order checkout; places instead of stock; cancelling |
| `controllers/productController.ts`, `services/variants.ts`, `publicCatalogue.ts`, `seo.ts` | Saving, filtering and showing options on pre-order |
| `controllers/orderController.ts`, `adminOrderController.ts`, `customerController.ts`, `vendorController.ts`, `vendorOrdersController.ts`, `vendorOverviewController.ts`, `services/vendorPerformance.ts`, `platformOverview.ts` | The new status; figures leave out pre-orders still waiting |
| `controllers/listingReportController.ts` | The new report reason |
| `services/notifications.ts`, `orderEmails.ts`, `emailTemplates.ts` | Messages for placed, arrived, new date, cancelled and late |
| `services/auditLog.ts`, `moderationLog.ts` | Show the new log entries |
| `routes/vendorRoutes.ts`, `adminRoutes.ts`, `config/database.ts` | Routes and the new collection |
| `server.ts`, `serverless.ts` | Run `sweepPreorders` with the other regular checks |

### Frontend, new

| File | Purpose |
| --- | --- |
| `utils/preorders.ts` | Dates in words, whether a pre-order is open, and limits |
| `frontApisRoute/preorders.ts` | The seller and administrator requests |
| `components/product/PreorderTerms.tsx` | Expected date, closing date and terms on the product page |
| `components/OrderTracking/PreorderStatus.tsx` | What the customer is waiting for, on the order page |
| `components/admin/PreorderBoard.tsx` (and its `.module.css`) | The seller's Pre-orders page, with "Goods arrived" and "Change date" |
| `pages/seller/SellerPreorders.tsx` | The seller's page |
| `pages/admin/AdminPreorders.tsx`, `pages/admin/preorders/` | The administrator's page: figures, tabs, filters, table, details, bulk actions and Create Pre-order. Stop, open and create work on GreenFarm's own products only |
| `pages/admin/lib/preorderPage.ts`, `tests/preorder-page.test.ts` | That page's rules, and 6 tests of them |
| `tests/preorders.test.ts` | 9 tests of dates, states and form checks |

### Frontend, changed

| Area | What changed |
| --- | --- |
| `components/admin/SellingOptionsEditor.tsx`, `utils/optionForm.ts` | "Product availability" and the pre-order details in the product form |
| `components/card/`, `pages/ProductPage.tsx`, `utils/catalogFilters.ts` | A card's badge and button both say "Order" and it names no date; the product page tells the date. The shop's filter |
| `pages/Product.tsx`, `components/product/` | Pre-ordering from the product page |
| `components/cart/`, `components/common/CartModal.tsx`, `pages/Cart.tsx`, `pages/Checkout.tsx`, `components/Checkout/CheckoutSummary.tsx` | The date on the basket line, the separate delivery at checkout and the tick box |
| `pages/MyOrders.tsx`, `pages/OrderTracking.tsx`, `components/OrderTracking/OrderTimeLine.tsx` | The Pre-orders tab and the new first step |
| `pages/seller/` | The menu entry, overview notice, order pages, inventory and products |
| `pages/admin/` | The menu entry, orders, inventory, dashboard, reports, logs, and stopping a seller's pre-orders |
