# Where GreenFarm's money comes from

The **Revenue** page (`/admin/revenue`) now shows every way money comes into GreenFarm. Each source is kept
apart, explained in plain words, charted, and backed by the list of payments it is made of. The page shows it to staff
who may see money (`finance:read` or `finance:write`); other staff see the marketplace sales only, as before.

## Two tabs

Staff who may see money see two tabs at the top of the Revenue page, one at a time:

- **GreenFarm's money** (opens first): everything below.
- **Marketplace sales**: every seller's order totals over time and by product. Its Export button sits on the "Revenue
  per product" panel, the table it downloads.

The open tab is in the address (`/admin/revenue?tab=sales`), so a refresh or the Back button keeps it. Each tab loads
its figures only when it is opened. The header stays the same on both tabs, so the tabs don't move when switching.
Staff without money permission see the marketplace sales only, without tabs.

## The five sources of GreenFarm's income

| Source | What it is | When it counts |
| --- | --- | --- |
| **GreenFarm's own goods** | What customers paid for the products GreenFarm sells itself, from its own store. Delivery and tax are not included. | The day the customer paid, once the order was delivered. |
| **Percentage from sellers** | The part of each seller's sale GreenFarm keeps. The seller receives the rest. Each order keeps the percentage that counted when it was placed. | The day the customer paid. |
| **Delivery fees** | What customers paid for delivery, including the charge for each extra seller on one trip, less the riders' part. Orders collected at the store have no rider. | The day the customer paid. |
| **Product Boosts** | What sellers paid to show a product in Sponsored Products on the home page, by mobile money or from their earnings. Unpaid boosts are not counted. | The day the payment came through. |
| **Official Store adverts** | What sellers paid to show their whole store in the Official Store row, paid the same way. | The day the payment came through. |

Before this change, paid Product Boosts and Official Store adverts were not counted in GreenFarm's income anywhere. They
now count on the Revenue page, on the Money overview and in the dashboard's money summary.

## What the page shows

For 7 days, 30 days, 90 days or a year:

1. **Four figures.**
   - GreenFarm's income after refunds.
   - What came in from all five sources before refunds.
   - GreenFarm's part of the refunds.
   - All money received, including the money GreenFarm only holds.
2. **One chart of the income.** Each column is split by source, day by day for 7 and 30 days, week by week for 90 days,
   and month by month for a year. A legend gives each colour its name and total. Pointing at a column shows what it is
   made of, and the Table button shows every figure.
3. **A card for each source.** Each card shows its amount, its share of the income, how many payments it came from,
   what the money is, and a "See the payments" button.
4. **Where all the money received goes.** Everything received is split into four parts that add up to it:
   - GreenFarm's income;
   - sellers' money (their goods, less GreenFarm's percentage and less boosts they paid from their earnings). Such a boost
     is no new money: customers paid it before, and it moves from the sellers' part to GreenFarm's. In a short period the
     sellers' part can be below zero, when they spent earnings from before it;
   - riders' part of delivery;
   - tax, kept aside and not income.
5. **Every payment behind one source**, chosen with buttons rather than a drop-down:
   - how it is counted;
   - its own chart;
   - the list of payments, 20 to a page. An order payment names the order and the seller, and its order number opens
     the order in Orders. A boost names the product, the seller, the package and how it was paid.

The marketplace sales (every seller's order totals) are on the second tab, unchanged.

## How it is counted

Nothing new is stored. Every figure is added up from records that already exist (orders, refunds, Product Boosts and
Official Store adverts), so past months are included and nothing can go out of step.

- **The database does the adding up.** The chart's columns are added up in MongoDB, not in the browser, and the order
  queries use the existing `paidAt` index.
- **The numbers agree with the Money overview.** GreenFarm's income after refunds is calculated the same way there, and
  a test checks that both pages give the same amount.
- **The chart matches the totals.** Its first column starts on the period's first day, so the columns add up exactly to
  the totals.
- **Nothing in the database changed.** There are no new collections, no migration and no new indexes. Boost payments
  are looked up without an index, which is fine because there are few of them (at most one open boost per product and
  one per store). If there are ever thousands, an index on `payment.paidAt` would help, and would need your approval
  first.

## Every file changed

| File | What changed and why |
| --- | --- |
| `backend/services/income.ts` (new) | The calculation.<br>`incomePeriod` works out the period and the chart's columns (days, weeks from Monday, or months; the first column starts on the period's first day).<br>`incomeOver` adds up each source over the period, column by column, with GreenFarm's part of the refunds and who all the money received belongs to.<br>`incomeEntries` lists the payments behind one source, newest first, 20 to a page.<br>`boostIncome` sums paid boosts and adverts for the Money overview. |
| `backend/controllers/financeController.ts` | Two new handlers:<br>`income` serves `GET /api/admin/finance/income?days=7\|30\|90\|365`.<br>`incomeEntries` serves `GET /api/admin/finance/income/:source?days=&page=`.<br>Both check the period and the source.<br>The Money overview now adds paid boosts and adverts to GreenFarm's income, and returns them as `boosts`. |
| `backend/routes/adminRoutes.ts` | The two new addresses. They need `finance:read` or `finance:write`, the same as the Money overview. |
| `backend/tests/finance.test.ts` | A new test checks that:<br>- every source is counted, and unpaid boosts are not;<br>- the Revenue page and the Money overview agree;<br>- the four parts of the money received add up to it;<br>- the chart's columns add up to the totals for every period;<br>- each source's payments add up to its total;<br>- wrong periods and sources are refused;<br>- staff without money permission are refused. |
| `frontend/src/frontApisRoute/finance.ts` | The types and calls for the two new addresses, and `boosts` on the Money overview. |
| `frontend/src/pages/admin/lib/incomeSources.ts` (new) | Each source's name, colour, what it is, how it is counted and where it is managed, and the chart's column labels. |
| `frontend/src/components/admin/IncomeChart.tsx` and `.module.css` (new) | The chart. Each column is split by source, with a legend, a readout for each column, and a Table button. It reuses the existing revenue chart's axis, grid, readout and table styles, so it looks like the other charts. |
| `frontend/src/pages/admin/components/IncomeSources.tsx` and `.module.css` (new) | The new section of the Revenue page, described above. |
| `frontend/src/pages/admin/AdminRevenue.tsx` | For staff with `finance:read` or `finance:write`, two tabs: "GreenFarm's money" (the new section) and "Marketplace sales".<br>The open tab is in the address (`?tab=sales`).<br>The sales figures load only when their tab is open.<br>Export moved onto the "Revenue per product" panel.<br>Other staff see the page as before. |
| `frontend/src/pages/admin/finance/FinanceOverview.tsx` | A new line in "How GreenFarm's income adds up": Product Boosts and Official Store adverts. |
| `frontend/src/pages/admin/pages.module.css` | One new style for the "Marketplace sales" heading. |
| `INCOME_SOURCES.md` | This document. |

## Chart colours

The five colours are the first five of a palette that was checked with a colour-blindness calculator: each pair next to
each other in a column stays distinguishable for the common kinds of colour blindness. Four of them are light on white,
so the chart never relies on colour alone:

- the legend writes out each source's name and total;
- pointing at a column lists its sources by name;
- the Table button shows every figure.

A source keeps its colour on every chart and in every period.
