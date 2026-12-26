# Brand advertising

Outside businesses (not sellers) pay GreenFarm to show a picture advert.

## How it goes

1. The business opens `/promote-your-brand` and sees its own name or picture in a small moving copy of the store, in each
   place. On the form (`/promote-your-brand/start`) it picks a package, sends its picture or GIF (or asks GreenFarm to design it
   for an extra price), and says when it starts. It can also ask us to choose the package.
2. The Super Admin sees the advert as shoppers will and presses **Approve**, or **Send back** with a reason (emailed).
   Staff add only what is missing: the package, the pictures we design, the price while a package has none.
3. The business gets an email with the price and its private payment link. It has 3 days; then its place is free again.
4. It pays on Paystack's page (mobile money or card), or another way that Finance confirms.
5. The advert shows by itself on its start and ends by itself. Paid late, it starts then and keeps all its days.
   Within about 15 minutes of the start it gets an email with a private link to its results page, and another one with
   the final numbers when the advert has ended.
6. Three days before the end the business gets one reminder. Renewing is one tap and a new payment; nothing is ever
   charged by itself.

A company that calls or writes instead: staff press **New campaign** (Brand Advertising → Campaigns), choose "A new company"
and type its details in the same form. The company and the draft are saved together, or neither. After that it goes the
same way: send for approval, approve, private payment link.

## The plans, then the form (2026-12-26)
Every "advertise" button (the home page's slide, banner, services and tile, and the footer) opens the plans.
`/promote-your-brand`, where a business types its name and sees itself in an example store, is linked from there.

`/promote?for=brand`: the packages as cards, with their prices, days and places. "Choose plan" opens the form with
the package chosen.

The form (`/promote-your-brand/start?package=…`) then has two steps, the picture and the details, beside the chosen plan.
It has no list of packages of its own: "Change plan" goes back to `/promote` and keeps what was typed, and the form
without a package (older links and emails) opens `/promote`.

`/promote` also has the sellers' Product Boost and Store Boost plans (BOOSTS_V2.md). Names, prices, days and places come
from Packages in Admin → Brand Advertising, so there is one place to change them. There the Super Admin can also mark one
package **Recommended** (an optional field; nothing changes in saved packages). It is their advice, not a claim about sales.

## The brand's results page

`/promote-your-brand/results#<id>.<key>`: a private dashboard for one advert, without an account.

- It shows whether the advert is live, paused or ended, the days left, how often it was seen and opened, a bar with its
  number for every day (the best day marked), each place, and a list of the days (newest or most seen first).
- It only shows. Nothing can be changed or paid there, and it never gets the price, contact details, staff, the history
  or another brand's numbers (`resultsView` in `backend/services/brandResults.ts` lists every field it sends).
- The key is made from JWT_SECRET with a word of its own, so the payment link and the results link never open each other.
- In a paid campaign staff can send the link again, or cancel it when it reached the wrong person. Cancelling makes a new
  link and the old one stops working at once; the new one is only emailed when someone presses Send.
- The page closes when the Super Admin deletes the campaign, and opens again when it is brought back.
- The two emails are sent once each, in production only. An advert that ended more than 7 days ago gets none.

## Who does what

| Step | Who |
| --- | --- |
| Read and close requests, send a payment or results link again, prepare an advert by hand, pause, cancel | Marketing (`marketplace:manage`) |
| Approve a request or advert, send it back, set the packages | Super Admin only |
| Confirm money paid online | Paystack, read back by the server |
| Confirm money that came another way, undo a mistaken confirmation | Finance (`finance:write`) |

Finance never sees the brand's contact details, and marketing can't confirm money.

## Rules

- Places: a slide in the home banner (never the first), between home page rows, category pages (all or one).
- Packages: Starter (category pages, 7 days), Standard (between home rows, 14), Premium (home banner, 30) and Full (all
  three, 30). Their names, places, days and prices, the design price, and how many adverts may share a place at a time
  (3 unless changed) are saved by the Super Admin (Brand Advertising → Packages and Settings). No price: the page says "We send you the
  price". Changes never touch old agreements. A business is charged what it saw; if that changed meanwhile, it is told.
- One picture is enough: it is shown whole in the other shape too, over a blurred copy.
- The payment link is `/promote-your-brand/pay#<id>.<key>`. The key is made from JWT_SECRET, so changing that secret
  makes old links stop working (send them again). The link opens one advert, without contact details.
- An online payment is recorded only when Paystack itself says it succeeded, with the exact price in GHS. Money that
  comes twice, is wrong, or is for a cancelled advert is never added: the office gets a notice to refund it in Paystack.
  An online payment can't be undone here.
- An advert not paid in time holds no place. It may still pay while there is room. If its money was already on the way,
  it runs anyway and the office is told that the place has one advert more.
- A renewal uses the same approved pictures and the package's price of that day, without the design price. An advert
  made by hand (New campaign) has no package and is renewed by hand.
- A request may start from 2 days ahead. A place that is full on those days can't be chosen; it is checked again on
  submitting, approving and moving (`checkRoom` in `backend/services/brandSettings.ts`).
- All times are Ghana time (UTC). Late money: the advert starts when the money is confirmed and keeps all its days, once.
  Marketing can also move the start of an approved advert that hasn't run.
- An advert may run only when it is approved, paid, inside its times and its brand is active. That is worked out from the
  times each time (`campaignState` in `backend/services/brandAdverts.ts`), so it ends by itself.
- Only a draft can be edited. Changing an approved advert takes it back to draft, and it needs approval again.
- The payment must be exactly the agreed price, and one payment number pays for one campaign. A paid price can't change.
- Cancelling or undoing a confirmation sends no money back; people arrange that.
- Pictures are uploaded here (1820 × 520 and 1080 × 675): JPG, PNG, WebP or GIF, at most 4 MB on Vercel. A GIF is rebuilt
  as a moving WebP, at most 150 frames and 40 million pixels in all. People who asked their device for less movement,
  or to save data, get the first frame only. Copies are always asked for as WebP: Cloudinary's f_auto fails for these.
- A picture sent with a request is stored only if the request is in order, and deleted when the request is closed or sent back unless
  a campaign uses it. These pictures share one storage limit (UPLOAD_VENDOR_QUOTA_MB). No HTML, scripts or outside trackers. Links: https or a store page.
- In the store one advert shows in each place: the second slide of the home banner, after Affordable Finds on the home
  page, and after the first four products of a category. Adverts that share a place take turns: each page view shows
  the next one, starting anywhere. Nothing about the shopper is kept. A picture is never cut: a blurred copy fills
  the rest of the banner. Links to other websites open in a new tab with rel="sponsored".
- Starting, pausing, ending and suspending reach shoppers within about two minutes (the CDN's copy).
- An advert is counted as seen when half of its picture has been on the screen for a second, once each time a page is
  opened, and as clicked when it is opened. Only a total for each campaign, day and place is kept: no cookies, no
  accounts, no addresses. Robots are left out where they say what they are. Anyone could send false views, so the
  numbers are a guide and no price may depend on them; adverts are paid by the day.
- Marketing sees the results in the campaign (Seen column and Results). Finance sees the money: brand adverts are the
  sixth source on the Revenue page, on the day the money arrived. A cancelled advert's money still counts. Money given
  back to a brand isn't recorded here, so it isn't taken off the income by itself.
- GreenFarm's own banners and hero slides are separate and unchanged.
- Every change is in the campaign's history and the audit log.
- Addresses and class names avoid "ad": ad blockers hide those.

## Deleting

Only the Super Admin deletes, for brand campaigns, Product Boosts and Official Store adverts alike. The page asks first and
says what will happen; the server decides it (`backend/services/advertDeletion.ts`).

| Advert | What happens |
|---|---|
| Never paid, no payment started | Erased for good, with the pictures nothing else uses |
| A payment was started but not finished | Leaves the list; kept hidden, and money that still comes brings it back by itself |
| Paid, and ended, cancelled or stopped | Leaves the list; the payment stays in Revenue and Finance |
| Running, or paid and still to run | Can't be deleted: cancel or stop it first, so a reason is kept |

- An unpaid Product Boost or Official Store advert counts as "started" for a day after it was asked for; then it is erased.
- Hidden ones are under the "Deleted" filter, where the Super Admin brings them back. Erased ones can't come back. An
  unpaid campaign is cancelled when it is deleted, and stays cancelled when it is brought back.
- Requests that are closed, sent back or approved can be deleted (the campaign of an approved one stays), and brands
  that have no campaign at all, hidden ones included.
- A seller's owner can take adverts that are over off the seller's own list; staff still see them.
- Deleting never sends money back. The audit log keeps who deleted what.

## Where it is

- Public: `/promote-your-brand` (`frontend/src/pages/promoteBrand/BrandLanding.tsx`), the page to read first, and
  `/promote-your-brand/start` (`PromoteBrand.tsx`), the form, which search engines leave out. Both are outside the store in
  their own layout (`frontend/src/layout/BrandRequestLayout.tsx`). A chosen package travels in the address
  (`?package=premium`); the name and picture only in the tab's memory (`draft.ts`). Linked from the home page (the banner
  below the popular products, "What we offer" and "Advertise with us"), `/sell#advertise` and the footer. At most 10 requests an hour from one address; a hidden box catches programs.
- The example store: `frontend/src/components/brands/StoreStage.tsx` (drawn with CSS, no real advert and nothing counted),
  `PlaceButtons.tsx`, `hooks/usePlaceTour.ts`, `utils/brandTour.ts`; used by the page and by the home page's banner
  (`components/landing/BrandInvite.tsx`), which staff can hide in Settings → Homepage sections. When a real place changes
  its look, change the example too.
- Store: GET `/api/content/brand-pictures`; `frontend/src/components/brands/BrandAdvert.tsx`,
  `hooks/useBrandPicture.ts`, `utils/brandPictures.ts`; used by `Hero.tsx`, `Home.tsx` and `Product.tsx`.
- Counting: POST `/api/content/brand-pictures/:id/seen` and `/opened`; `frontend/src/utils/brandCounts.ts`,
  `hooks/useSeen.ts`; `backend/services/brandCounts.ts`, `models/BrandCount.ts`; income in `services/income.ts`.
- Results: `frontend/src/pages/admin/brands/AdvertResults.tsx`, `pages/admin/lib/advertResults.ts`.
- Admin: `/admin/marketplace/brands` (`frontend/src/pages/admin/brands/`; its figures in `pages/admin/lib/brandStats.ts` and its
  filters in `campaignList.ts`, tested in `frontend/tests/brand-stats.test.ts`) and `/admin/finance/brand-payments`.
- The brand's results: `/promote-your-brand/results` (`BrandResults.tsx`, `DayChart.tsx`, `DayList.tsx`, `PlaceResults.tsx`,
  `frontend/src/utils/brandResults.ts`); POST `/api/content/brand-results`; `backend/services/brandResults.ts`; staff:
  `ResultsLinkBox.tsx` and POST `/api/admin/marketplace/brand-campaigns/:id/results-link` and `/new`.
- Paying: `/promote-your-brand/pay` (`BrandPay.tsx`); POST `/api/content/brand-pay`, `/start` and `/renew`;
  `backend/services/brandPay.ts` and `brandEmails.ts`; Paystack's notices in `controllers/momoController.ts`; reminders
  in the servers' 15-minute sweep, in production only.
- Server: `models/Brand.ts`, `BrandCampaign.ts`, `BrandEnquiry.ts`, `BrandSettings.ts`; `services/brandAdverts.ts`, `brandSettings.ts`; `controllers/brandController.ts`.
- Deleting: `backend/services/advertDeletion.ts`, `frontend/src/pages/admin/lib/advertDeletion.ts`; also used by
  `/admin/marketplace/boosts` and the seller's Boosts page.
- Tests: `backend/tests/brand-adverts.test.ts`, `brand-packages.test.ts`, `brand-results.test.ts` (one on each side), `product-boosts.test.ts`, `frontend/tests/brand-times.test.ts`, `brand-pictures.test.ts`, `brand-counts.test.ts`, `brand-landing.test.ts`; the income in `backend/tests/finance.test.ts`.
