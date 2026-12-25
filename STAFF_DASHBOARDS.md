# Staff and their dashboards

The **Super Admin** adds staff under **Administration > Administrators & Permissions > Add administrator**, and ticks what each
person is in charge of. They sign in on the admin page with the temporary password, choose their own, and get a dashboard
and a menu with only that work. A person can have several jobs.

**Each duty sees only its own work.** A page or a record that belongs to another duty doesn't open, even by typing its address:
the page says "This isn't part of your work", and the server refuses the data. The Super Admin sees everything. Two people
with the same job share that work, so nobody pays the same seller or counts the same cash twice.

| Job | Their dashboard shows | Their pages |
| --- | --- | --- |
| Finance | Income, money owed to sellers, riders' cash, refunds, and the money to look after today | Rider Payments and everything under Finance |
| Vendors | Live, suspended and waiting vendors | Vendors, Vendor Applications |
| Products | Products on sale or to check, stock, what to restock | Everything under Catalogue, and Deals & Discounts |
| Orders | Orders by stage, the newest orders | Orders, Pre-orders |
| Delivery | Orders waiting for a rider, delivery performance | Delivery Partners, Applications, Assignments, Fee & Rates |
| Customers | Number of customers | Customers, with each customer's own orders |
| Marketing | Links to their pages | Promotions, Featured, Notifications, and the shop's settings |
| Reports | Total sales and revenue | Revenue, Reports (product and sales files) |

**Only the Super Admin** can add staff, read the audit and moderation logs (they show what every staff member does), change
GreenFarm's mobile money number and the riders' cash limit, change the main delivery fee (Delivery staff set the price of each
route), set GreenFarm's percentages, change tax, choose the first day of
the percentages, open payments to sellers and ask sellers to accept the agreement. No job includes these.

## Who does what with one order

| Step | Who | What they don't see |
| --- | --- | --- |
| Place it for a customer who phones, confirm, pack or cancel it (one or several at once) | Orders | Who holds the cash, which colleague chose the rider |
| Give it to a rider, hand it to the customer's own rider, or complete it by phone | Delivery, under **Delivery Assignments > Needs a rider** | The customer's email, how much cash a rider holds (only "Must hand in cash"), orders not confirmed yet |
| Count the cash, check the mobile money, pay the seller, refund | Finance, under **Rider Payments** and the Finance pages | The orders, riders and customers pages |

GreenFarm's own pre-orders are the one job that needs two duties: recording that goods arrived changes both stock and orders, so
it needs Products and Orders together (or the Super Admin).

To change someone's work, press **Access** next to their name. They are signed out and get the new dashboard when they sign in.

## How it works

A job is a name for a set of permissions (`frontend/src/pages/admin/lib/staffJobs.ts`). Only the permissions are saved, so
there was nothing to change in the database, and staff added earlier have a dashboard too. The pages only hide what isn't
someone's work; **the server checks the permission on every request** (`backend/config/platformPermissions.ts`,
`backend/routes/adminRoutes.ts`). **Choose exact permissions instead** gives a person less or more than a job, for example only
looking at finance.

No permission is in two jobs. `activity:read` (the logs) is in none. What each duty sees of an order is decided in one place,
`backend/services/staffOrders.ts`.

Tests: `backend/tests/staff-isolation.test.ts` tries every admin address with every job, and fails when a new address doesn't
say whose work it is. Also `frontend/tests/staff-jobs.test.ts`, `backend/tests/platform-admin.test.ts` and
`backend/tests/rider-payments.test.ts`.
