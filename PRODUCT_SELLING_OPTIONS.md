# GreenFarm: selling units, package sizes and product options

A product can be sold in several ways at once: rice by the 5kg bag, the 25kg bag and the olonka. Each way is a **selling option** with its own price, "was" price, stock, SKU and on/off switch.

- **Sellers and GreenFarm staff** add and edit options in the product form, and change stock and price per option.
- **Shoppers** choose an option on the product page. Their basket, checkout and order name exactly that option.
- **Administrators** manage the list of units, and switch the **delivery fee** on or off and change it.
- **Delivery** is described, and offered, across all 16 regions of Ghana instead of Accra only.

Which units and sizes suit a product follows from its type: see [product types](PRODUCT_TYPES.md).

Nothing existing had to be rewritten: products saved before this feature keep selling, with the same price, stock and links. There is no new package and no new index.

## Decisions

| Decision | Why |
| --- | --- |
| Options are stored **inside the product** (`Product.variants`, at most 12) | A product page reads one document, and an order changes an option and its product's summary together |
| The **first option has the product's own ID** | Old baskets, orders and links name only a product. They now mean its first option, without being rewritten |
| A product with no saved options has **one implied option** made from its own unit, price and stock | The site works the same before, during and after the migration |
| `price`, `originalPrice`, `discount`, `unit` and `stock` stay on the product as a **summary** | Cards, sorting, filters, search and the existing indexes go on working. The summary shows the cheapest option in stock; its stock is the total |
| Stock counts **selling units** | 10 means ten bags, never ten kilograms. Nothing converts between a bag, a basket and an olonka |
| A container has **no fixed size** | Only kilogram, gram, litre, millilitre and piece are measurements. For a bag or a basket the seller states the size, and can mark it "about" |
| Options are **switched off, never deleted** | A cancelled order must be able to put its stock back on the option that was bought |
| Built-in units live in code; administrators' changes are laid over them | A new database needs no set-up step, and a unit in use can't disappear |

## How it works

### Selling and buying

1. The product form sends `variants[]`. For an option that is already saved it sends only the fields that changed, and a new stock figure goes with the one the form was opened with (`expectedStock`). If an order changed the stock meanwhile, the save is refused (409), nothing is written, and the form shows the new figure.
2. `middleware/validate.ts` checks the shape. `services/variants.ts` checks the rules: a unit from the list, a size where one is needed, a price above zero, no repeated size or SKU, and at least one option on.
3. A card shows "From GH₵35.00" when the prices differ, and "Choose option" instead of adding to the basket. Options that are out of stock can be seen but not chosen. The page never changes a shopper's choice by itself.
4. A basket line is a product **and** an option (`/api/cart/:productId/:variantId`). The limit of 20 per order applies to each line.
5. Checkout prices the options again from the database, then takes stock with one conditional update per line, inside the order's transaction. Two shoppers can't both buy the last bag.
6. The order keeps a copy of the option: label, unit, size, price and SKU. Cancelling puts the stock back on that option, once.

### The delivery fee (Admin → Delivery Fee & Rates)

| Setting | Effect |
| --- | --- |
| **Charge for delivery** off | Delivery is free on every order, whatever the route |
| **Standard delivery fee** | Charged on every route without its own rate (GH₵0 to GH₵1,000) |
| **Free delivery on larger orders**, and its amount | Delivery is free above that amount for one seller's order; it can be switched off |
| **Rates by route** (already existed) | One price from a seller's region to a customer's region. A route marked "Not delivered" still can't be ordered to |

- Until these are first saved, the previous values apply: GH₵23, free over GH₵250.
- A change reaches the next basket and checkout straight away. Placed orders keep the fee they were placed with. If the total changed while someone was checking out, they are asked to confirm the new one.
- It needs the delivery management permission. Who changed it, when, and the last 20 values are kept and appear in the audit log.

## API

| Method | Route | Who | Action |
| --- | --- | --- | --- |
| GET | `/api/selling-units` | Public | The units in use |
| GET, POST | `/api/admin/selling-units` | `categories:manage` | List with use counts; add a unit |
| PATCH | `/api/admin/selling-units/:code` | `categories:manage` | Rename or switch off (the code is permanent) |
| PUT | `/api/admin/delivery/settings` | Super Admin, with the password again | `feeEnabled`, `deliveryFee`, `freeDeliveryEnabled`, `freeDeliveryOver`, and optionally `method`, `distanceBase`, `distancePerKm` |
| POST, PATCH | product routes (GreenFarm and seller) | As before | Also take `variants[]`; the older `price`, `unit` and `stock` still work for a product with one option |
| PATCH, DELETE | `/api/cart/:productId/:variantId` | Customer | One basket line. The routes without an option mean the first one |

## Data

| Collection | Change |
| --- | --- |
| `products` | `variants[]`: `_id`, `label`, `sellingUnit`, `packageQuantity`, `measurementUnit`, `approximate`, `price`, `originalPrice`, `discount`, `stock`, `sku`, `isActive` |
| `carts` | `items.variant` (missing means the first option) |
| `orders` | `items.variant`, `sellingUnit`, `packageQuantity`, `measurementUnit`, `approximate`, `sku` |
| `sellingunits` (new) | Only the units administrators added or changed |
| `deliverysettings` (new) | One record, `_id: "delivery"` |

**Indexes: none added.** Measured with `backend/scripts/explainQueries.ts` (a temporary database of about 20,000 products and 50,000 orders), every existing request reads the same number of documents as before. The stock filters look inside options, but only after the seller index has narrowed the listings: 520 documents for a seller's "needs restocking", 1,105 for GreenFarm's "out of stock". Those measurements used products without saved options. SKUs are unique within a product only, so they need no index.

## Security and seller isolation

- The browser sends IDs and quantities. Prices, stock, fees and totals always come from the database.
- Every product read or write by a seller is inside that seller's scope, and an option is only looked up inside a product already found there. Another seller's product or option ID gives 404.
- A seller's stock figures and SKUs are never sent to shoppers or riders. Switched-off options aren't sent to shoppers.
- Changing only the price or stock keeps a listing live, as before. Adding an option, or changing its unit, size or name, sends it back for review (trusted sellers are exempt, as for other edits).
- Labels and SKUs are limited in length and characters. Unknown fields sent for units and fees are refused, and those routes are rate limited.

## The migration (optional, not run)

The store doesn't need it. It writes down the implied option of products whose unit states a size ("200g" becomes 200 gram).

```
cd backend
npx tsx scripts/migrateSellingOptions.ts                          # dry run: changes nothing
npx tsx scripts/migrateSellingOptions.ts --apply --backup <file>  # changes, and saves a record
npx tsx scripts/migrateSellingOptions.ts --restore <file>         # undoes it
```

- It uses the database named in `backend/.env`, **which is the live one**. Release this version of the site first.
- A unit that states no size ("Cup") is listed for a person to choose, never guessed.
- It can be run again safely. It stops, with nothing written, if a product changed in between or if the totals don't match.

## Files

### Backend, new

| File | Purpose and main functions | Database |
| --- | --- | --- |
| `config/sellingUnits.ts` | Built-in units, measurements and their conversion (used only to spot repeated sizes) | None |
| `models/productOptions.ts` | Option schema and pure rules: `optionsOf`, `activeOption`, `summaryOf`, `suggestedLabel`, `optionIdentity`, `readSize` | None |
| `models/SellingUnit.ts`, `models/DeliverySettings.ts` | The two new records | Schemas |
| `services/sellingUnits.ts` | `allSellingUnits`, `sellingUnitsByCode`: built-in list plus changes | Reads `sellingunits` |
| `services/variants.ts` | `applyOptions` (checks and applies the options sent), `optionChanges` (for the activity log), stock filters | Works on a product the caller read in its own transaction |
| `services/optionMigration.ts`, `scripts/migrateSellingOptions.ts` | Plan, apply and undo the migration | Writes `products.variants`, only with `--apply` or `--restore` |
| `controllers/sellingUnitController.ts` | List, add and change units | One write per change, recorded in the operations log |
| `tests/selling-options.test.ts` | 17 tests through the real API | Temporary database |

### Backend, changed

| File | What changed |
| --- | --- |
| `models/Product.ts`, `Cart.ts`, `Order.ts`, `PlatformOperation.ts` | Option fields; two new audit actions |
| `middleware/validate.ts` | `productOptions`, and the option on cart and order lines |
| `controllers/productController.ts` | Create, edit, list and count by option |
| `controllers/cartController.ts`, `routes/cartRoutes.ts` | A line is a product and an option |
| `services/orders.ts`, `services/checkout.ts` | Price, reserve and restock the chosen option |
| `controllers/orderController.ts`, `adminOrderController.ts`, `vendorOverviewController.ts` | Pricing settings; sales and stock by option |
| `services/publicCatalogue.ts`, `controllers/marketplaceListingsController.ts`, `services/seo.ts` | Which options each audience sees; price range for search engines |
| `services/notifications.ts` | Low-stock notices name the option |
| `config/pricing.ts`, `services/deliveryFees.ts`, `controllers/deliveryRateController.ts` | Delivery charges come from the saved settings |
| `routes/adminRoutes.ts`, `app.ts`, `config/database.ts` | New routes and collections |
| `config/siteDefaults.ts`, `services/emailTemplates.ts` | "Ghana" instead of "Accra" |
| `scripts/explainQueries.ts` | Two stock-filter measurements |

### Frontend, new

| File | Purpose |
| --- | --- |
| `utils/sellingOptions.ts` | What shoppers and stock lists show: `optionsOf`, `startingOption`, `withOption`, `optionRows`, `lineKey` |
| `utils/optionForm.ts` | The form's checks and the request it sends: `checkOptions`, `optionInputs`, `withFreshStock` |
| `components/product/VariantPicker.tsx` | The option tiles: radio buttons, usable from the keyboard |
| `components/admin/SellingOptionsEditor.tsx` (and its `.module.css`), `unitCategories.ts` | "Product selling options", shared by the seller and GreenFarm forms |
| `pages/admin/AdminSellingUnits.tsx`, `pages/admin/components/DeliveryFeePanel.tsx` | The two new admin screens |
| `frontApisRoute/sellingUnits.ts`, `hooks/useSellingUnits.ts` | Loads the unit list once per visit |
| `tests/selling-options.test.ts` | 10 tests of the two helper files, basket lines and limits |

### Frontend, changed

- **Shopping:** `ProductPage`, the three product cards, `ProductTabs`, `CartContext`, `CartLine`, `CartModal`, `CartSignInDialog`, `Checkout`, `CheckoutItems`, `OrderTracking`, `CheckoutOrder`, `usePricing`, `sellerGroups`.
- **Seller Center:** `SellerProductForm`, `SellerProducts`, `SellerInventory`, `SellerPromotions`, `SellerOrderDetail`, `lib/activity`.
- **Admin:** `AdminProductForm`, `AdminProducts`, `AdminInventory`, `AdminDeals`, `AdminDashboard`, `AdminRevenue`, `AdminReports`, `AdminMarketplaceProducts`, `AdminDeliveryRates`, `StockModal`, `PricingModal`, `VendorProductsTab`, `OrderDetailsModal`, `AssignmentDetailsModal`, `Badge`, and `lib/` (`stock`, `navigation`, `auditLog`).
- **API and types:** `types/index.ts`; `cart`, `client`, `deliveryRates`, `marketplaceListings`, `orders`, `products` and `vendors` in `frontApisRoute/`.
- **Wording only (Ghana):** `CheckoutAddress` (city and region now start empty), `AddressForm`, `Banner`, `Hero`, `PartnerCallout`, `AdvertSettings`, `SeoSettings`, `FlashDeals`, `Product`, `officialStore`, `index.html`.

## Tests run (20 December 2026)

| Check | Result |
| --- | --- |
| Backend tests (`npm test`), temporary database | 305 passed, 0 failed |
| Frontend tests (`npm test`) | 115 passed, 0 failed |
| Frontend type check, lint and production build | No errors |
| The built site in a real browser (headless Edge, phone and desktop widths) with the real API on a temporary database | All checks passed, no page errors |

The browser run followed one product all the way: a seller adds three options, GreenFarm approves it, a shopper buys two of them while the delivery fee is switched off and then changed, the seller restocks one option, and a form opened before a stock change is refused. It found four faults that were then fixed: an empty SKU blocked saving, a field label wasn't linked to its box, order pages didn't show the size bought, and an admin table was too wide.

Not tested: real phones, Safari and Firefox, and the migration against a copy of the live data.

## Known limits

- Price filters and price sorting use the price shown on the card, not every option's price.
- The Deals page lists a product only when the option shown on its card is reduced.
- Stock pages count products, so a page can show more rows than its count.
- SKUs are unique within one product, not across a seller's whole shop.
- Delivery prices don't depend on weight: a 50kg sack costs the same to deliver as a 200g pack.
- **Going back to the older version of the site is only safe until sellers add second options.** The older version would sell every option at the one price on the card.
- Text already saved in Admin → Settings isn't changed by a release. The live home page banner, the "Serving Accra" feature and the search engine text still mention Accra and must be edited there.
