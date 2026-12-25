# Percentages, tax, sellers' money and refunds

Who may do what: the **Super Admin** sets every percentage, the tax and when sellers can be paid. Staff with "Pay sellers
and refund" (`finance:write`) record payments and refunds. Staff with "View finance" (`finance:read`) only look, and see
account numbers masked. Nobody can handle the money of a business they belong to.

**No money moves by itself.** Staff send payments and refunds from GreenFarm's own mobile money or bank, and the system
records them.

To give someone this work, add them with the **Finance** job (STAFF_DASHBOARDS.md). They get a finance dashboard, and also count
riders' cash and check mobile money.

## To start (Admin > Finance)

Everything starts as it was before: tax 10%, no percentage, the whole delivery fee to GreenFarm, paying sellers closed.

1. **Commission** (Admin → Finance): set the normal one, then any category, product or size that differs.
2. **Tax & Money Settings > The seller agreement**: see who accepted the current wording. **Ask them to accept** sends the
   others a message and an email; **Remind** does it for one seller. Each seller is asked at most once a day. Nothing is blocked while someone hasn't accepted.
3. On the same page, choose the first day. Sellers get at least 7 whole days' notice, in Seller Center and by email.
4. When GreenFarm is ready to pay sellers, switch on **Open payments to sellers**. Owners then add where to be paid.

## The percentage

[COMMISSION_RULES.md](COMMISSION_RULES.md) explains price ranges, examples and what to check. In short:

- The most exact one counts: the **size**, else the **product**, else its **category**, else the **normal** one, else 0. In each,
  a price range that holds the price of one unit counts before its one percentage.
- Empty means "use the more general one". **0% is a real percentage**: GreenFarm takes nothing there.
- It comes out of the seller's price. The customer pays the same, and it is never taken from delivery or tax.
- GreenFarm's own products have none: their whole price is already GreenFarm's.
- Percentages are from 0 to 50, with up to two decimals. Each item is rounded to the nearest pesewa.
- The product form tells the seller "You will receive GH₵…" while they type a price. With price ranges it lists the
  percentage for every price, and warns when a lower price would pay them more. The seller still chooses.
- **An increase waits.** Once the percentages count (or start within days), a change that costs a seller more starts after
  7 whole days, because the seller agreement promises that. The old percentage counts until then, the sellers it matters
  to are told, and the product form shows both. Taking away a product's 5% when its category says 10% is an increase too.
- A decrease counts at once. Saving another percentage replaces an increase that is still waiting.
- If someone changed the same percentage after you opened the page, your save is refused. Reload and try again.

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

### A second person approves (since 2026-12-25)

One person can't send a seller's money alone. A payment a staff member starts shows **Waits for approval**: nobody can
record it as paid, and Paystack isn't asked to send it, until the **Super Admin or another finance administrator**
approves it on the seller's page. The one who started it can't approve it, and neither can staff who work for that
business. Who approved it, and when, stays on the payment and in the audit log. Until then it can still be cancelled.
The Super Admin's own payments don't wait. Pay Sellers' badge counts the payments waiting, and the Super Admin gets a
bell note for each.

The seller agreement promises the money **within 7 days after it is ready**. "Pay by" on Pay Sellers is that day for the
seller's oldest money, the soonest first, and turns into **Late** after it; the Money Overview says so too. It is only a
reminder: nothing is sent by itself. The days run even while paying sellers is closed.

An order belongs to one payment only, and a transaction ID can be used once, so the same earnings can't be paid twice.
"Correct a mistake" adds to or takes from the next payment, with a reason the seller reads.

Changing where the money goes needs the owner's password, and the owner gets an email about it.

### Letting Paystack send the money

Off until the Super Admin switches on **Let Paystack send the money** in Tax & Money Settings. Staff still press **Pay** and
type their password; they then choose **Paystack** or **I send it myself**. Paystack's answer finishes the payment:

| Paystack says | What happens here |
|---|---|
| Sent | Paid, and the seller is told |
| Refused, failed or returned | The orders are ready to be paid again; the Super Admin gets a notice with the reason |
| Still sending, or no answer | "Being sent". The orders stay locked, so nobody pays twice. Press **Check with Paystack** |
| Needs a code | Type the code Paystack sent to the business's phone |

- Mobile money only, and not within 48 hours after the seller changed the account. Those are paid by hand.
- The money and Paystack's fee come from GreenFarm's Paystack balance. The fee is not counted on the Money pages.
- With a test key no real money moves, but orders are marked as paid. Use a live key for real sellers.
- Paystack's notices must reach `/api/payments/paystack/webhook` (the same address as for customers' payments).

The code is in `backend/services/paystackTransfers.ts`.

### When a seller asks for their money

Sellers don't have to wait for the promised day: **Withdraw cash** on their Home and Earnings pages asks for everything that is
ready. It moves no money. You see it on Pay Sellers ("Asked for their money"), on the menu's number and under Needs Your
Attention. Then **Pay** as above, or **Say no** with a reason the seller reads. The seller sees Requested, Being sent, Paid.

- Only the business owner can ask, with their password. Five wrong ones pause it for 15 minutes.
- At least GH₵50 must be ready. Less is still paid on the promised day.
- After the payment account is added or changed, nobody can ask for 48 hours, and an open request ends.
- One request at a time. The owner gets an email about each one.
- If orders or refunds change after they asked, you pay the new amount, not the one they asked for.
- **It wasn't sent** leaves the request open, so the seller doesn't have to ask again.

The rules are in `backend/services/withdrawals.ts`.

## Refunds

For delivered and paid orders only; others are cancelled instead. Give the customer the money first, then record it:
which items and how many, whether the delivery fee goes back, who pays, and how it was paid. Tax goes back with the goods.

- **The seller pays**: their part is taken from their next payment, and GreenFarm gives up its percentage on those goods.
- **GreenFarm pays**: the seller keeps their money.

When a staff member records a refund the seller pays, the seller isn't charged yet: **Seller charges to approve** at the
top of Refunds lists it until the Super Admin or another finance administrator decides. **Approve the charge** takes it
from the seller's next payment and tells them; **GreenFarm pays instead** leaves the seller's money alone, and the
refund then reads as if GreenFarm paid from the start. Never decided by the one who recorded it. The customer's refund
itself is recorded at once either way. The Super Admin's own refunds are charged at once, as before.

## The weekly money summary

Every Monday the Super Admin (ADMIN_EMAIL) gets an email with every payment to a seller and every refund of the week
before: who started, approved and finished each, and what still waits for approval. A bell note says it was sent. It
is sent once a week, by the live site only, and only when email is set up.

Refunds are for whole items (2 of the 3 boxes), not an amount of your choice. Goods don't go back into stock.

## Cash missing from a rider

A short hand-in puts the difference under **Rider Payments > Missing cash** until the rider repays it, or staff with
"Pay sellers and refund" let it go with a reason. The seller is paid in full either way.

## Nothing is counted twice

An answer can get lost on a bad connection, so somebody presses Save again. Each save carries what was on the screen:

- a refund: how much the order had already given back;
- a correction: what the seller's open corrections came to;
- a repayment of missing cash: how much was still missing;
- the settings (tax and money, GreenFarm's mobile money number, the delivery fee): the version of the settings.

If that is no longer true, nothing is saved and the page says so. This also stops an old page from undoing a newer change.

Paying a seller, correcting their money and buying a boost from earnings wait for each other (`lockSellerMoney` in
`backend/services/sellerEarnings.ts`), so the same money can't be spent twice. Tests: `backend/tests/audit-step-3.test.ts`.

## The seller agreement

Its words are in `backend/config/sellerAgreements.ts` and, for everyone to read, on `/sell/terms`. A new seller accepts them
when applying. When an agreement gets a new `version`, the owner of each business sees a notice on every Seller Center page
until they accept it under **Agreements**; what they accepted before stays on record with its date.

**What GreenFarm has to do itself**: keep sellers' money in an account of its own and never spend from it. The system can
show what is owed, but it can't see or protect GreenFarm's accounts. The wording names Ghanaian laws; a lawyer should read it,
and say whether collecting money for sellers needs a licence from the Bank of Ghana.

## What the overview means

GreenFarm's income = its own goods + percentages + delivery fees − riders' part − refunds GreenFarm paid for − percentages given back on refunds. Sellers'
goods and tax are never counted as income. Ask an accountant how tax must be registered and paid to the GRA.

The page (redesigned 2026-12-23) only draws what `GET /api/admin/finance/overview` sends. `pages/admin/lib/moneyOverview.ts`
groups those figures for the ring (adds up to the income) and the bar (adds up to what customers paid), and each section is
a file in `pages/admin/finance/overview/`. The same money has the same colour in both; sellers' sales and GreenFarm's
percentage of them share the blue. Tests: `frontend/tests/money-overview.test.ts`.

Sellers see the same split on each order (`pages/seller/SaleSplit.tsx`) and on their Earnings page (`pages/seller/earnings/`):
total sold, GreenFarm's cut, their cut. Only members who may see earnings get it, and it uses the percentage saved on the order when it was placed.

## For developers

| Part | Where |
| --- | --- |
| Rules in force | `backend/services/finance.ts`, `models/FinanceSettings.ts` |
| Which percentage counts, and the sums | `backend/services/commission.ts`, `models/CommissionRate.ts` |
| Price ranges inside a percentage | `backend/models/commissionBands.ts` |
| What a seller receives while typing a price: the percentage, every range, and a warning when a lower price pays more | `frontend/src/pages/seller/PriceShare.tsx`, `utils/sellerCommission.ts` |
| The Commission Management page: cards and counts, rules, range editor, all changes, calculator (rules saved there go through `controllers/financeController.ts`) | `frontend/src/pages/admin/finance/commission/` |
| The same range rules on screen: gaps, drops and what costs sellers more | `frontend/src/utils/commissionRanges.ts` |
| Reading, comparing and describing a percentage that is saved | `backend/services/commissionRules.ts` |
| Saved on each order at checkout | `backend/services/checkout.ts`, `models/Order.ts` (`taxRate`, `commission`, `riderShare`, per-item `commissionRate`, `commission` and `commissionRule`: which rule decided it) |
| The agreement, and who accepted it | `backend/config/sellerAgreements.ts`, `services/vendorAgreements.ts`, `controllers/sellerAgreementController.ts` |
| What sellers are owed, and paying once | `backend/services/sellerEarnings.ts`, `models/SellerPayout.ts`, `models/SellerAdjustment.ts` |
| The chart, order list and totals on a seller's Earnings page | `backend/services/sellerEarningsReport.ts` (reads only) |
| The Tax & Money Settings page | `frontend/src/pages/admin/finance/FinanceSettings.tsx`, its parts in `finance/settings/`, the form's rules in `pages/admin/lib/moneySettings.ts` |
| Refunds | `backend/services/refunds.ts`, `models/Refund.ts` |
| Second approval of payments and seller charges (security audit GF-05) | `backend/services/sellerEarnings.ts` `approvePayout`, `services/refunds.ts` `approveSellerCharge` / `declineSellerCharge`, `backend/tests/payout-approval.test.ts` |
| The weekly money summary | `backend/services/financeSummary.ts` (claims each week in `weekly_summaries`), `services/emailTemplates.ts` `financeSummaryEmail` |
| Missing cash | `backend/services/riderPayments.ts`, `models/RiderShortage.ts` |
| Screens | `frontend/src/pages/admin/finance/`, `pages/seller/SellerEarnings.tsx` and its parts in `pages/seller/earnings/`, `pages/seller/PayoutDetailsDialog.tsx` |
| Tests | `backend/tests/finance.test.ts`, `backend/tests/seller-earnings-page.test.ts`, `frontend/tests/seller-earnings.test.ts`, `backend/tests/commission-bands.test.ts`, `backend/tests/seller-agreements.test.ts`, `frontend/tests/commission.test.ts`, `commission-ranges.test.ts`, `seller-commission.test.ts` |

Balances are worked out from the orders each time instead of being stored, so they can't drift. Customers never
receive the percentage, GreenFarm's part or the rider's part (`present` in `backend/services/orders.ts`). A rider sees only
their own part of the orders they delivered, on Earnings and Delivery History (`backend/services/riderHistory.ts`).
No migration is needed: new fields are optional, and the new collections and indexes are made when the server starts.
