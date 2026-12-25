# Where GreenFarm's money comes from

The **Revenue** page (`/admin/revenue`) shows every way money comes into GreenFarm: how much, from where, who the money
belongs to, and every payment behind it. Staff who may see money (`finance:read` or `finance:write`) see two tabs. Other
staff with access to the page see the marketplace sales only, without tabs.

## The six sources of GreenFarm's income

| Source | What it is | When it counts |
| --- | --- | --- |
| **GreenFarm's own goods** | What customers paid for the products GreenFarm sells itself. Delivery and tax are not included. | The day the customer paid, once the order was delivered. |
| **Seller commissions** | The part of each seller's sale GreenFarm keeps. The seller receives the rest. Each order keeps the percentage that counted when it was placed. | The day the customer paid. |
| **Delivery fees** | What customers paid for delivery, one fee for each product, less the riders' part. Orders collected at the store have no rider. | The day the customer paid. |
| **Product boosts** | What sellers paid to show a product as Sponsored. Unpaid boosts are not counted. | The day the payment came through. |
| **Official store adverts** | What sellers paid to show their whole store in the Official Store row. | The day the payment came through. |
| **Brand advertising** | What other businesses paid to show a picture advert, once Finance has confirmed the money. | The day the money arrived. |

A new way for money to come in must be added in two places: `backend/services/income.ts` and `SOURCE_INFO` in
`frontend/src/pages/admin/lib/incomeSources.ts`.

## Tab 1: GreenFarm's Income

For 7 days, 30 days, 90 days or 12 months:

1. **Four cards**, each compared with the same number of days before, with a small line of the period:
   - Platform Income: what GreenFarm keeps from all six sources, after its part of refunds;
   - Total Funds Collected: everything customers, sellers and brands paid, including money GreenFarm only holds;
   - Seller Payouts: the sellers' part of this period's sales;
   - Tax Allocation: tax customers paid, kept aside and not income.
2. **Income Trends.** Columns split by source, by day, week or month. A year can't be shown by day (365 columns don't
   fit). Pointing at a column shows its amounts; the button beside the switch shows the same figures as a table.
3. **Income by Source.** The six sources, largest first. "View details" explains each one and opens its payments.
4. **Where the Money Goes.** Everything collected, split into GreenFarm's income, sellers' money, riders' part and tax.
   The four parts always add up to the total. Beside it:
   - Settled Payments: money GreenFarm really has. Cash a rider hasn't handed in, and mobile money not yet found on the
     statement, are left out;
   - Pending Payouts: what is owed to sellers today, whatever the period (opens Paying sellers);
   - Refunds: what customers got back in the period (opens Refunds).
5. **Revenue Transactions.** Every payment, with pages of 10, 20, 50 or 100. Filter by source or status, or search by
   order number, seller or brand, product or advert name, or exact amount. "View" shows one payment in full, with a link
   to its order. An order with both goods and delivery appears twice, once for each source.

The period, filters, search and page number are in the address, so a refresh or the Back button keeps them.
**Export** downloads every payment that matches the filters, not only the page on the screen.

## Tab 2: Marketplace Sales

Every seller's order totals, GreenFarm's own included. Most of this money is the sellers', so it is kept apart from
GreenFarm's income. Its cards are always today, this week and this month, so there is no period to choose. The product
table has pages, and Export downloads all of it.

## How it is counted

Nothing new is stored. Every figure is added up from records that already exist (orders, refunds, boosts and adverts),
so past months are included and nothing can go out of step.

- **The database does the adding up**, not the browser. One page of payments is read at a time.
- **The numbers agree with the Money overview.** A test checks that both pages give the same income.
- **The chart matches the totals.** Its first column starts on the period's first day.
- **Nothing in the database changed.** No new collections, migration or indexes. Boosts are looked up without an index,
  which is fine while there are few of them. If there are ever thousands, an index on `payment.paidAt` would help, and
  would need the owner's approval first.

## The addresses

All three need `finance:read` or `finance:write`, and refuse wrong values.

| Address | What it returns |
| --- | --- |
| `GET /api/admin/finance/income?days=7\|30\|90\|365&by=day\|week\|month` | The totals, the chart's columns, the period before, and what is owed to sellers. |
| `GET /api/admin/finance/income/payments?days=&source=&filter=&q=&page=&limit=` | One page of payments and how many match. |

## Where the code is

| File | What it does |
| --- | --- |
| `backend/services/income.ts` | The calculation. `splitPeriod` makes the chart's columns, `incomeOver` adds up each source and the period before, `incomePayments` lists, filters and searches the payments. |
| `backend/services/sellerEarnings.ts` | `owedToSellers`: what sellers are owed today. |
| `backend/controllers/financeController.ts` | Checks the values asked for, then calls the services. |
| `frontend/src/pages/admin/AdminRevenue.tsx` | Chooses the tab, by permission and address. |
| `frontend/src/pages/admin/revenue/` | The page, one file for each part: `IncomeTab` and `SalesTab`, then the cards, chart, sources, ring, transactions and payment window. One style file, `revenue.module.css`. |
| `frontend/src/pages/admin/lib/revenuePage.ts` | The page's sums and words (changes, shares, card lines, filters, export rows). Tested without a browser. |
| `frontend/src/pages/admin/lib/incomeSources.ts` | Each source's name, colour and explanation, and the chart's column labels. |
| `frontend/src/pages/admin/lib/chartScale.ts` | The round numbers beside a chart, shared by both revenue charts. |

Tests: `backend/tests/finance.test.ts` and `frontend/tests/revenue-page.test.ts`.

## Chart colours

A source keeps its colour on every chart and in every period. The chart never relies on colour alone: the legend names
each source, pointing at a column lists its sources by name, and the table shows every figure.
