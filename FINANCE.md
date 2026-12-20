# Percentages, tax, sellers' money and refunds

Who may do what: the **Super Admin** sets every percentage, the tax and when sellers can be paid. Staff with "Pay sellers
and refund" (`finance:write`) record payments and refunds. Staff with "View finance" (`finance:read`) only look, and see
account numbers masked. Nobody can handle the money of a business they belong to.

**No money moves by itself.** Staff send payments and refunds from GreenFarm's own mobile money or bank, and the system
records them.

## To start (Admin > Finance)

Everything starts as it was before: tax 10%, no percentage, the whole delivery fee to GreenFarm, paying sellers closed.

1. **Percentages**: set the normal one, then any category, product or size that differs.
2. **Tax & Money Settings**: choose the first day. Sellers get at least 7 days' notice, in Seller Center and by email.
   Before choosing it, update the seller agreement "Marketplace fees and commissions", which still says there are none.
3. When GreenFarm is ready to pay sellers, switch on **Open payments to sellers**. Owners then add where to be paid.

## The percentage

- The most exact one counts: the **size**, else the **product**, else its **category**, else the **normal** one, else 0.
- Empty means "use the more general one". **0% is a real percentage**: GreenFarm takes nothing there.
- It comes out of the seller's price. The customer pays the same, and it is never taken from delivery or tax.
- GreenFarm's own products have none: their whole price is already GreenFarm's.
- Percentages are from 0 to 50, with up to two decimals. Each item is rounded to the nearest pesewa.
- The product form tells the seller "You will receive GH₵…" while they type a price.

## Tax and delivery

Tax can be switched off or changed (0 to 50%). It is worked out on the goods. When it is off, shoppers see no tax line.
The rider's part is a percentage of the delivery fee the customer paid. Free delivery has no fee, so the rider's part is 0.
Paying riders their part isn't recorded anywhere yet; the overview only shows what it comes to.

**An order keeps the rules it was placed under.** Later changes never touch it. Orders from before this feature have no
percentage.

## Paying a seller

| State | Meaning |
| --- | --- |
| Not with GreenFarm yet | A rider still holds the cash, or nobody has confirmed the mobile money |
| Waiting days | GreenFarm has it, but the days after payment aren't over (2 to start with) |
| Can be paid | Ready |

1. Open the seller, check the account and press **Pay**. If the account changed in the last 7 days, phone the seller first.
2. **Start payment** fixes the orders, the amount and the account. Nobody can start a second one meanwhile.
3. Send the money yourself.
4. **I sent the money**: record the transaction ID. The seller is told. Or **It wasn't sent**: the orders are ready again.

An order belongs to one payment only, and a transaction ID can be used once, so the same earnings can't be paid twice.
"Correct a mistake" adds to or takes from the next payment, with a reason the seller reads.

Changing where the money goes needs the owner's password, and the owner gets an email about it.

## Refunds

For delivered and paid orders only; others are cancelled instead. Give the customer the money first, then record it:
which items and how many, whether the delivery fee goes back, who pays, and how it was paid. Tax goes back with the goods.

- **The seller pays**: their part is taken from their next payment, and GreenFarm gives up its percentage on those goods.
- **GreenFarm pays**: the seller keeps their money.

Refunds are for whole items (2 of the 3 boxes), not an amount of your choice. Goods don't go back into stock.

## Cash missing from a rider

A short hand-in puts the difference under **Rider Payments > Missing cash** until the rider repays it, or staff with
"Pay sellers and refund" let it go with a reason. The seller is paid in full either way.

## What the overview means

GreenFarm's income = its own goods + percentages + delivery fees − riders' part − refunds GreenFarm paid for − percentages given back on refunds. Sellers'
goods and tax are never counted as income. Ask an accountant how tax must be registered and paid to the GRA.

## For developers

| Part | Where |
| --- | --- |
| Rules in force | `backend/services/finance.ts`, `models/FinanceSettings.ts` |
| Which percentage counts, and the sums | `backend/services/commission.ts`, `models/CommissionRate.ts` |
| Saved on each order at checkout | `backend/services/checkout.ts`, `models/Order.ts` (`taxRate`, `commission`, `riderShare`, per-item `commissionRate`) |
| What sellers are owed, and paying once | `backend/services/sellerEarnings.ts`, `models/SellerPayout.ts`, `models/SellerAdjustment.ts` |
| Refunds | `backend/services/refunds.ts`, `models/Refund.ts` |
| Missing cash | `backend/services/riderPayments.ts`, `models/RiderShortage.ts` |
| Screens | `frontend/src/pages/admin/finance/`, `pages/seller/SellerEarnings.tsx`, `pages/seller/PayoutDetailsDialog.tsx` |
| Tests | `backend/tests/finance.test.ts`, `frontend/tests/commission.test.ts` |

Balances are worked out from the orders each time instead of being stored, so they can't drift. Customers and riders
never receive the percentage, GreenFarm's part or the rider's part (`present` in `backend/services/orders.ts`).
No migration is needed: new fields are optional, and the new collections and indexes are made when the server starts.
