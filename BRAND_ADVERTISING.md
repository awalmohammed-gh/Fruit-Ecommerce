# Brand advertising

Outside businesses (not sellers) pay GreenFarm to show a picture advert. Built in three steps; each needs the owner's OK.

1. **Records:** requests, brands, campaigns, approval and payment.
2. **Showing the adverts** in the three places, taking turns.
3. **Views, clicks and income report:** daily totals only, no tracking of people.

## Who does what

| Step | Who |
| --- | --- |
| Read requests, add brands, prepare, submit, pause, cancel | Marketing (`marketplace:manage`) |
| Approve an advert or send it back | Super Admin only |
| Confirm that the money arrived, undo a mistaken confirmation | Finance (`finance:write`) |

Finance never sees the brand's contact details, and marketing can't confirm money.

## Rules

- Places: a slide in the home banner (never the first), between home page rows, category pages (all or one).
- The request page asks for a place (each with its price a day) or a budget, a start (date and time) with a number of
  days, and the business's details with a picture or GIF. The end follows from the start and the days.
- Prices a day, and how many adverts may share a place at a time (3 unless changed), are saved by the Super Admin
  (Brand Adverts → Prices). No price: the page says "We send you the price". New prices never change old agreements.
- A request may start from 2 days ahead. A place that is full on those days can't be chosen; it is checked again on
  submitting, approving and moving (`checkRoom` in `backend/services/brandSettings.ts`).
- All times are Ghana time (UTC). Late money: the advert starts when Finance confirms and keeps all its days, once.
  Marketing can also move the start of an approved advert that hasn't run.
- An advert may run only when it is approved, paid, inside its times and its brand is active. That is worked out from the
  times each time (`campaignState` in `backend/services/brandAdverts.ts`), so it ends by itself.
- Only a draft can be edited. Changing an approved advert takes it back to draft, and it needs approval again.
- The payment must be exactly the agreed price, and one payment number pays for one campaign. A paid price can't change.
- Cancelling or undoing a confirmation sends no money back; people arrange that.
- Pictures are uploaded here (1820 × 520 and 1080 × 675): JPG, PNG, WebP or GIF, at most 4 MB on Vercel. A GIF is rebuilt
  as a moving WebP, at most 150 frames and 40 million pixels in all. People who asked their device for less movement,
  or to save data, get the first frame only. Copies are always asked for as WebP: Cloudinary's f_auto fails for these.
- A picture sent with a request is stored only if the request is in order, and deleted when the request is closed unless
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

## Where it is

- Public: `/promote-your-brand` (`frontend/src/pages/promoteBrand/`), outside the store in its own layout
  (`frontend/src/layout/BrandRequestLayout.tsx`), linked from `/sell#advertise` and the footer. At most 10 requests an hour from one address; a hidden box catches programs.
- Store: GET `/api/content/brand-pictures`; `frontend/src/components/brands/BrandAdvert.tsx`,
  `hooks/useBrandPicture.ts`, `utils/brandPictures.ts`; used by `Hero.tsx`, `Home.tsx` and `Product.tsx`.
- Counting: POST `/api/content/brand-pictures/:id/seen` and `/opened`; `frontend/src/utils/brandCounts.ts`,
  `hooks/useSeen.ts`; `backend/services/brandCounts.ts`, `models/BrandCount.ts`; income in `services/income.ts`.
- Results: `frontend/src/pages/admin/brands/AdvertResults.tsx`, `pages/admin/lib/advertResults.ts`.
- Admin: `/admin/marketplace/brands` and `/admin/finance/brand-payments`.
- Server: `models/Brand.ts`, `BrandCampaign.ts`, `BrandEnquiry.ts`, `BrandSettings.ts`; `services/brandAdverts.ts`, `brandSettings.ts`; `controllers/brandController.ts`.
- Tests: `backend/tests/brand-adverts.test.ts`, `frontend/tests/brand-times.test.ts`, `brand-pictures.test.ts`, `brand-counts.test.ts`; the income in `backend/tests/finance.test.ts`.
