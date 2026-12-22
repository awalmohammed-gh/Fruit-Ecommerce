# Admin Add product: same design as the seller's

The admin's **Add product** page (`/admin/products/new`) and **Edit product** page (`/admin/products/:id/edit`) now
look and work like the seller's Add product page (`/seller/:slug/products/new`).

## What changed for the admin

Before, the admin form was one long page: a "Basic information" panel with the category as a list, then "Product selling
options" and "Search and sharing", with a "Media" and "Summary" column on the right.

Now it has the seller's design:

- **Four numbered steps, one on screen at a time**:
  1. **Product**: the name, the category and what the product is.
  2. **Photo**: the main photo, up to 4 more photos, the description, how to store it, and certified organic.
  3. **Prices**: the sizes, prices and stock.
  4. **Check**: everything as it will be saved, with a "Change" button beside each part. Search and sharing (SEO) and
     an "At a glance" box with the price, availability, extra photos and, when editing, the rating are here too.
- **"What to do" directions** beside each step on a computer, and above it on a phone.
- **No drop-downs**: the categories are picture cards (each category's own picture, or its newest product's), and what
  the product is, its package and its size are buttons too, as on the seller's page.
- **A new product's steps open in order**: "Next" checks the step and marks what is missing. "Back" returns to the
  previous step without losing anything. The last step's button is **Save product**.
- **A saved product opens at any step** (the step bar works like tabs) and saves from any step with **Update product**.
  **Delete** is still there.
- **Quick Entry** stays above the first step for new products, as on the seller's page.
- The step is in the address (`?step=photo`), so the browser's Back button goes to the previous step.

## What did not change

- **What is saved, and how.** The same fields go to the same endpoints (`productsApi.create`, `productsApi.update`,
  `productsApi.getManaged`), with the same checks. Stock is still sent only when it was edited, so a sale made while the
  form is open is never overwritten. When the stock changed meanwhile, the new figures are still shown.
- **The server.** There are no backend changes, no database changes and no new indexes.
- **The seller's page.** Only three comments changed in the seller files.
- **New packages.** None were installed.

## Every file changed

| File | What changed and why |
| --- | --- |
| `frontend/src/pages/admin/AdminProductForm.tsx` | Rewritten as four steps.<br>It reuses the seller's parts: `ProductSteps` (the numbered bar), `StepLayout` (a step with its directions) and `ProductSummary` (the last step's check), all from `pages/seller/ProductSteps.tsx`; and `stepFromParam`, `firstProblem`, `PRODUCT_STEPS`, `stepNames` and `quickGuide` from `pages/seller/lib/productSteps.ts`, with the step styles from `ProductSteps.module.css`.<br>The admin's own directions are in `adminGuide`, because they mention admin-only things: Manage categories, extra photos, the low stock level and SEO.<br>The main photo now uses the shared `ImageField`, the same as the seller's page (upload, or paste an address and press "Use"; folder `products`). The extra photos keep their own upload.<br>Field errors show when "Next" or "Save" is pressed, next to the field, and focus moves to the first one.<br>Saving, deleting, the stock safety and Quick Entry work as before. |
| `frontend/src/pages/admin/pages.module.css` | Removed four rules that only the old layout used: `.formLayout` and `.formAside` (the right-hand column), `.uploadRow` (the old upload button row) and `.before` (spacing above the old form). The phone rule that listed `.formLayout` now lists only `.mainGrid`. I searched every page and component first: nothing else used them. |
| `frontend/src/pages/seller/ProductSteps.tsx` | Comment only: it now names the admin form as a second user. |
| `frontend/src/pages/seller/lib/productSteps.ts` | Comment only: the same. |
| `frontend/src/pages/seller/SellerProductForm.tsx` | Comment only. It said the seller's layout followed the admin form; now it says the admin form reuses the seller's steps. |
| `ADMIN_PRODUCT_FORM.md` | This document. |

## Checks that were run

| Check | Result |
| --- | --- |
| Type check (`npx tsc -b`) | No errors |
| Lint (`npx eslint .`) | No errors |
| Frontend tests (`npm test`) | 220 of 220 passed |
| Production build (`npm run build`) | Succeeded |
| Browser walk-through | 36 of 36 checks passed, no page errors |

The walk-through used headless Edge against a temporary server with an in-memory database, not the live database. The
admin signed in and:

- **Added a product.**
  - The page has the four steps, the directions and Quick Entry. The later steps stay closed until the earlier ones are
    done.
  - The categories are 11 picture cards, and there are no drop-downs anywhere.
  - "Next" with nothing filled in marked the missing name, category and photo.
  - "Back" kept what was typed.
  - Empty prices kept it on the Prices step.
  - The check showed the name, description, storage, organic label and price. It saved, and it went back to the product
    list.
  - The saved product had what was typed: organic, the storage text and the photo.
- **Edited the same product.**
  - It opened straight at the Prices step, with every step open, Update product and Delete.
  - The price was changed there and saved: the server then had the new price.
  - The last step showed the rating.
- **Opened the page on a phone (390 px wide).** Nothing scrolled sideways.

The backend tests were not run, because nothing in the backend changed.
