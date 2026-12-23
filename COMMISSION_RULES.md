# Commission: what GreenFarm keeps from a seller's price

Admin → Finance → **Commission**. Only the **Super Admin** can change a rule. Finance staff can look. Sellers see their
own result while they type a price, and customers never see any of it.

Money, refunds and paying sellers are in [FINANCE.md](FINANCE.md).

## Which percentage counts

GreenFarm asks these places in order and stops at the first one with an answer:

1. the **size** (Rice, 25kg bag)
2. the **product** (Rice)
3. the **category** (Grains)
4. the **normal** percentage
5. nothing is set anywhere: **0%**

In each place, a **price range** that holds the price comes first. Without one, the place's own percentage counts. With
neither, the next place is asked. **Exactly one percentage counts. They are never added up.**

- **0% is an answer:** GreenFarm takes nothing. **Empty is not:** the next place is asked.
- The price is what **one unit** costs the customer, after any discount. Three bags at GH₵20 are GH₵20, not GH₵60.
- The first price of a range is in it, the last one is not: "GH₵50 to below GH₵150" holds 50.00 and 149.99, not 150.00.
- Ranges in one place can't overlap. A gap is allowed: those prices use the place's own percentage, or the next place.
- A place can have 10 ranges. Percentages go from 0 to 50, with up to two decimals.
- It comes out of the seller's price. It is never added for the customer, and never taken from delivery or tax.
- GreenFarm's own products have none.

### Example

| Price of one unit | Percentage |
| --- | --- |
| below GH₵50 | 2% |
| GH₵50 to below GH₵150 | 4% |
| GH₵150 and above | 6% |

| The customer buys | GreenFarm keeps | The seller receives |
| --- | --- | --- |
| 1 at GH₵49.99 | GH₵1.00 (2%) | GH₵48.99 |
| 1 at GH₵50.00 | GH₵2.00 (4%) | GH₵48.00 |
| 3 at GH₵20.00 | GH₵1.20 (2%) | GH₵58.80 |

The second line pays the seller **less** than the first. That happens wherever the percentage goes up. The editor warns
you, and the product form warns the seller and says which price pays as much again (here GH₵51.03).

## When a change starts

- **A change that costs sellers more, at any price, waits at least 7 whole days.** The seller agreement promises that. The
  old rule counts until then, and the sellers it matters to get a message and an email.
- Taking away a range, a size or a product's rule can cost more too, when the next place is higher. Then it also waits.
- **Anything else counts at once** and replaces a change that was still waiting.
- **Placed orders never change.** Each item keeps its percentage, its amount and the rule that decided it. Refunds give
  back GreenFarm's part of those same amounts.
- No percentage is taken at all until the start date in **Tax & Money Settings**. That is the only on/off switch.

## Changing a rule safely

1. Try a real product and price in the **calculator**. It saves nothing, and uses the same sums as an order.
2. Open the rule, change it, and read the warnings: prices left out, and prices where sellers would earn less.
3. Write a reason. It is kept in the **History** with your email and the time.
4. If the page says someone else changed it, reload. Nothing was saved.

To undo a change, save the old values again (they are in the History). If that costs sellers more, it waits 7 days too.

## Good to know

- A rule for a **size** or a **product** belongs to exactly that one. A different size uses the product's rule, a product
  added again starts without its own, and a product moved to another category uses that category's rule.
- GreenFarm reviews such changes before they go live. A **trusted seller** skips reviews, but **not when the change would
  lower GreenFarm's percentage** for a size at its price, now or once an announced increase starts. The product then waits
  under Vendors Products → In review and is not in the shop, and you and the seller both see why. It is checked when they:
  - move a product to another category;
  - add or change a size, on a product that has a size with its own rule;
  - add a product, or rename one, with the name of another product of theirs that has its own rule.
- After a rejection, a trusted seller's next version of that product is reviewed too.
- A change of price alone is never reviewed. So a seller could move a product while its price is in a range where both
  categories take the same, and change the price afterwards. A product added again under a different name can't be recognised.
- A deleted category keeps its rule. A new category with the same address (slug) would use it again: check it there.
- The History keeps the last 20 changes of each rule. The activity log keeps a short line about every change.

## For developers

| What | Where |
| --- | --- |
| The one decision, the sums, and what counts as an increase | `backend/services/commission.ts` (`rateFor`, `commissionOf`, `raises`) |
| Checking a range; the saved fields | `backend/models/commissionBands.ts`, `CommissionRate.ts` |
| Reading and describing a saved rule | `backend/services/commissionRules.ts` |
| Trusted sellers' changes that lower the percentage | `backend/services/commissionDrop.ts` |
| The admin's requests; the seller's | `backend/controllers/financeController.ts`, `sellerEarningsController.ts` |
| The same decision on screen | `frontend/src/utils/commissionRanges.ts`, `sellerCommission.ts` |
| The page; the lines under a seller's price | `frontend/src/pages/admin/finance/commission/`, `pages/seller/PriceShare.tsx` |

- **Prices in ranges are whole pesewas** (5000 is GH₵50.00). Percentages are plain numbers (6.25). Each order line is rounded
  to the nearest pesewa, half up.
- A rule is saved whole: a range or size left out of the request is removed. `version` must be the one the page was given
  (null for a new rule), or the save is refused with 409.
- A waiting change sits in `next` with its day. Nothing runs on that day; readers compare the date (`ruleAt`).
- Checkout reads the products once and their rules once, inside the order's transaction, however many items there are.
- If the decision changes, change it on the server **and** the website. A test compares the two on thousands of prices.

| Request (under `/api/admin/finance`) | Who | What |
| --- | --- | --- |
| `GET /rates`, `/rates/products`, `/rates/history` | finance:read | The rules, products with their own, every change |
| `GET /rates/test?product&size&price&quantity` | finance:read | The calculator; saves nothing |
| `PUT /rates/normal`, `/rates/category/:slug`, `/rates/product/:id` | Super Admin | Save a rule |

Sellers use `GET /api/vendors/:slug/commission?product=` (catalog:read), for their own business only.

Tests: `backend/tests/commission-bands.test.ts`, `commission-drop.test.ts`, `finance.test.ts`,
`seller-agreements.test.ts`;
`frontend/tests/commission.test.ts`, `commission-ranges.test.ts`, `seller-commission.test.ts`.
