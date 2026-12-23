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
Nobody can type a promise. Both kinds are shown on the home page only. Add a place there only when shoppers can see it.

### New server checks

| Check | Why |
| --- | --- |
| The page sends the price and days the seller saw (`seenPrice`, `seenDays`). If the package has changed, the answer is 409 with the new price, and nothing is charged or saved. | A seller never pays a price they didn't see. The amount still comes only from the saved package. Pages opened before this change don't send them and are not checked. |
| A kind can't be bought while its home page row is hidden (Settings → Homepage Content). | Nobody would see the boost. Running boosts are not changed. The staff Boosts page says so too. |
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
| `frontend/src/pages/admin/BoostPackageManager.tsx`, `.module.css` (new) | The switch, the limit, the tabs and the lists. Replaces the old form in `AdminBoosts.tsx`. |
| `frontend/src/pages/admin/BoostPackageDialog.tsx` (new) | Adding and editing, with the preview. |
| `frontend/src/utils/boostPackageList.ts` (new) | Moving, putting back, and what is wrong with a package being typed. |
| `frontend/src/components/admin/BoostPackageCard.tsx` | Shows the badge and the description. |

## Not done yet (each needs approval)

3. Cards for running boosts, history, and **Boost Again** (a new payment at today's price).
4. Reminders one day before a boost ends and when it ends.
5. More places (category pages, search, Vendors page), then views and clicks.
