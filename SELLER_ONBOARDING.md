# Seller onboarding

How a business applies to sell on GreenFarm, how GreenFarm reviews it, and how an approved application becomes a
working shop. This replaces the five-step application from Seller Center Phase B.

## The applicant's journey

1. **Start.** At `/sell/apply`, a signed-out visitor signs in or creates a GreenFarm account. The same account is
   used for shopping and selling. A signed-in account with no application sees "Before you start" (what to have
   ready). Starting creates a **draft** on the server.
2. **Seven steps** in a focused layout (`SellerOnboardingLayout`). It shows the logo, Help (the store's phone and
   email) and Exit, and has no store navigation or footer:

   | Step | Section | What it asks |
   |---|---|---|
   | 1 | account | Full name, phone. If email is configured on the server and the account's email isn't confirmed, a 6-digit code is sent by email. |
   | 2 | business | Name, shop address (slug, checked live), type (individual, sole proprietorship, registered company, partnership, cooperative), registration status and number, partner or member count, optional TIN, description, optional logo (2 MB) and optional cover image (5 MB, recommended 1600 × 600) |
   | 3 | location | Ghana only: region, city, address, GhanaPost digital address, where it operates from, pickup notes, business phone, WhatsApp, business email, optional extra phone |
   | 4 | categories | One main category and up to 10 more, chosen from the active store categories |
   | 5 | verification | Owner's legal name, ID type and number, and private documents: the front of the ID is required. A registration certificate is required for registered companies, partnerships and cooperatives that say they are registered. |
   | 6 | agreements | Each agreement in `backend/config/sellerAgreements.ts`, accepted one by one. The version and acceptance time are stored for each. |
   | 7 | review | Everything, with Edit links, masked ID numbers and anything still incomplete. Submitting asks for confirmation. |

   "Continue" applies every rule for the step on the server. "Previous", the step list and "Save and exit" save
   the step without checking it. The step is kept in the address (`?step=3`). Drafts expire 60 days after the last
   save.
3. **Submit.** The application moves to **pending** in one transaction. The transaction also gives it a reference
   (for example `GFS-2026-7KQ4XM`), claims the shop address and notifies the admins. The applicant is then emailed and
   taken to `/sell/status`, which shows:
   > Thank you for applying to become a GreenFarm seller. Your application has been submitted successfully. Our team
   > will review your information and notify you once a decision has been made.

## Statuses

```
draft → pending → under_review → approved
                ↘       ↓      ↘ changes_requested → pending (resubmitted)
                  rejected ← ← ←
rejected → under_review (reopened by an admin)
```

Only the applicant moves a draft to pending, or sends a corrected application back. Every other move is made by an
admin. `APPLICATION_TRANSITIONS` in `backend/models/SellerApplication.ts` is the single source of these rules.
Approved is final.

## Admin review

- **Seller Applications** (`/admin/seller-applications`): counts by status, search (business, reference, name,
  email), status tabs, sort and pages of 20. Drafts are never listed.
- **Detail page** (`/admin/seller-applications/:id`): every section with what is incomplete, and documents opened
  one at a time through a five-minute private link (each opening is recorded). It also shows the agreements with
  their versions, and the full history, including which operator acted.
- **Actions:**
  - start review;
  - approve;
  - request changes: choose the sections and write a message of at least 10 characters. The applicant can then edit
    only those sections;
  - reject: a reason of at least 10 characters, emailed to the applicant;
  - reopen a rejected application.

  Viewing needs `vendors:read`. Actions and document links need `vendors:manage`.
- **Sellers** (`/admin/vendors`, formerly labelled "Seller Applications") still manages approved and suspended
  businesses, and applications made before the redesign.

## Approval

`backend/services/sellerApproval.ts` approves in one transaction, and approving twice is safe. In that transaction it:

1. creates the business, or updates in place an earlier rejected business of the same owner, so its links keep working;
2. makes the applicant the owner;
3. copies the documents and agreements onto the business's private administration record;
4. logs the activity;
5. marks the application approved;
6. notifies the applicant.

The email ("Your GreenFarm Seller Application Has Been Approved", with an "Access Seller Dashboard" button) is sent
only after the transaction commits. The new shop is ready to sell straight away. The dashboard overview shows an
optional checklist (logo, cover image, first product, view the shop), which the seller can hide. The cover image can
be changed later from Business profile (up to 5 MB). Without a cover image the shop page shows GreenFarm's default
banner.

## Decisions taken for this version

- **No payment step.** Owners add where to be paid later, on their Earnings page (FINANCE.md). Since 2026-12-20 the
  agreements say how sellers' money is kept ("your-money"), when they are paid ("payments"), what GreenFarm's percentage is
  ("fees") and who pays for a refund. Businesses that already sell accept changed wording in Seller Center > Agreements.
- **ID for everyone.** The certificate is required only from registered companies, partnerships and cooperatives
  that say they are registered. It is optional for individuals and sole proprietors.
- **Email confirmation.** It is required only when email is configured on the server. Accounts created through the
  code-verified sign-up count as confirmed (`User.emailVerifiedAt`).
- **Seller terms version 2026-12-20.** Sections 5 to 8 say the same as those agreements (a test compares them), and
  section 10 says the owner's ID is required.

## Older data

There is no migration script, and nothing destructive runs:

- an unfinished draft from the old form becomes an application on the owner's next visit;
- an older pending or decided vendor application is shown read-only on `/sell/status` and blocks a new application;
- an owner whose older self-service application was rejected can start a new one. It is pre-filled, and approving it
  updates the same business.

## Files

| Area | Files |
|---|---|
| Model and rules | `backend/models/SellerApplication.ts`, `backend/services/sellerApplication.ts`, `backend/config/sellerAgreements.ts` |
| Applicant API | `backend/controllers/sellerApplicationController.ts`, `backend/routes/vendorRoutes.ts` (`/api/vendors/application/...`) |
| Admin API | `backend/controllers/adminSellerApplicationController.ts`, `backend/routes/adminRoutes.ts` (`/api/admin/seller-applications/...`) |
| Approval | `backend/services/sellerApproval.ts` |
| Emails | `backend/services/emailTemplates.ts`, `backend/services/sellerEmails.ts` |
| Applicant pages | `frontend/src/layout/SellerOnboardingLayout.tsx`, `frontend/src/pages/sellerCenter/SellerApply.tsx`, `.../onboarding/*`, `.../SellerStatus.tsx`, `.../onboarding.css` |
| Admin pages | `frontend/src/pages/admin/AdminSellerApplications.tsx`, `AdminSellerApplicationDetail.tsx` |
| Form rules | `frontend/src/utils/sellerApplicationForm.ts` (tested in `frontend/tests/seller-application.test.ts`) |
| Tests | `backend/tests/seller-application.test.ts`, `seller-review.test.ts`, `vendor-onboarding.test.ts` |
