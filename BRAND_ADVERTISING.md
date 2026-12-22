# Brand advertising

Outside businesses (not sellers) pay GreenFarm to show a picture advert. Built in three steps; each needs the owner's OK.

1. **Records (this step):** requests, brands, campaigns, approval and payment. Shoppers see only the request page.
2. **Showing the adverts** in the three places, taking turns. Not built.
3. **Views, clicks and income report:** daily totals only, no tracking of people. Not built.

## Who does what

| Step | Who |
| --- | --- |
| Read requests, add brands, prepare, submit, pause, cancel | Marketing (`marketplace:manage`) |
| Approve an advert or send it back | Super Admin only |
| Confirm that the money arrived, undo a mistaken confirmation | Finance (`finance:write`) |

Finance never sees the brand's contact details, and marketing can't confirm money.

## Rules

- Places: a slide in the home banner (never the first), between home page rows, category pages (all or one).
- An advert may run only when it is approved, paid, inside its days and its brand is active. That is worked out from the
  dates each time (`campaignState` in `backend/services/brandAdverts.ts`), so it ends by itself.
- Only a draft can be edited. Changing an approved advert takes it back to draft, and it needs approval again.
- The payment must be exactly the agreed price, and one payment number pays for one campaign. A paid price can't change.
- Cancelling or undoing a confirmation sends no money back; people arrange that.
- Pictures are uploaded here (1820 × 520 and 1080 × 675). No HTML, scripts or outside trackers. Links: https or a store page.
- GreenFarm's own banners and hero slides are separate and unchanged.
- Every change is in the campaign's history and the audit log.
- Addresses and class names avoid "ad": ad blockers hide those.

## Where it is

- Store: `/promote-your-brand` (`frontend/src/pages/PromoteBrand.tsx`), linked from `/sell#advertise` and the footer.
  At most 5 requests an hour from one address; a hidden box catches programs.
- Admin: `/admin/marketplace/brands` and `/admin/finance/brand-payments`.
- Server: `models/Brand.ts`, `BrandCampaign.ts`, `BrandEnquiry.ts`; `services/brandAdverts.ts`; `controllers/brandController.ts`.
- Tests: `backend/tests/brand-adverts.test.ts`.
