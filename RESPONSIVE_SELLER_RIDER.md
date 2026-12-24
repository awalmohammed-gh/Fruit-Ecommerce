# Seller and delivery-partner pages on every device

Branch `feature/responsive-seller-rider`. Small CSS and markup fixes, found by measuring the seller workspace, the
Seller Center (sell, terms, sign-in) and the delivery-partner pages on real browser sizes. No data, API, database or
index changes. Nothing installed.

## What was checked

30 pages, each at 9 sizes: 320×640, 360×740, 390×844, 414×896 (phones), 844×390 (phone on its side), 768×1024
(tablet), 1024×768 (tablet on its side), 1280×800 and 1440×900 (laptops). That is 270 measurements, run in headless
Edge against a temporary copy of the site with a temporary database. For each one the check looked for:

- the page scrolling sideways;
- anything sticking out past the screen edge;
- tap targets smaller than about 24px;
- text boxes with text under 16px, which make an iPhone zoom in.

Found before the fixes:

- No page scrolled sideways at any size. The only thing past the edge was the hidden "Skip to content" link, which is
  meant to be off screen until a keyboard user reaches it.
- No small text boxes anywhere.
- The rider pages had no small tap targets.
- On tablets (768 to 1279 pixels wide), five seller tables were wider than their box: Products, Stock, Orders,
  Earnings and On sale. The last column, which holds the Edit buttons, was cut off and had to be scrolled to.
- Several seller links were small to tap on a phone: order numbers (14px high), "Read and accept it", "All orders"
  and "View all", product names, the Seller Center footer links, "Back to marketplace", and the sign-in links
  "Create one" and "Forgot your password?".
- The 7/30/90 days and Chart/Table switches were 30px high.
- On a 390-pixel phone, "GH₵1,342.00" broke over two lines in the half-width number cards of the seller's Home page.
- On the rider's Home page, the four number cards touched the "Needs Your Attention" box, with no space between.
- Older browsers (Safari before 15.4, Firefox before 121, Chrome before 105) did not highlight the chosen answer in
  the seller's Add product steps. The highlight used only the CSS `:has()` selector, which those browsers lack.

## What changed, file by file

### frontend/src/components/admin/DataTable.tsx
The shared table used by the seller workspace and the admin pages.
- A column can now be marked `optional: true`, meaning nice to have. On tablets (768 to 1279 pixels) an optional
  column is left out when the table is short of room. Phones (stacked cards) and wide screens still show it.
- The header cell and every body cell of such a column get a `data-optional` attribute, which the CSS uses. This
  includes the cells of the grey loading rows.
- The comment at the top says so. Nothing changes for columns that aren't marked.

### frontend/src/components/admin/ui.module.css
- **Tablets (768 to 1279 pixels):**
  - table cells use 10px side spacing instead of 20px;
  - the product cell's minimum width goes from 220px to 170px;
  - columns marked optional are hidden.

  Measured afterwards: every seller table fits its box at 768, 820, 912, 1024 and 1180 pixels.
- **Touch screens (`pointer: coarse`, so phones and tablets, not a mouse):**
  - the switch buttons (`.segment`) are 40px high instead of 30px. The height comes from a new variable,
    `--gf-segment-height`, which defaults to 30px, so mouse screens are unchanged (measured at 30px);
  - links in tables (`a.cellPrimary`, such as order numbers and product names, and links styled `cellSecondary`)
    get an invisible tap area 12px above and below them. It is a `::after` box, so nothing moves on the page.
- **Phones under 480 pixels:** the big numbers in stat cards (`.statValue`) use `clamp(1rem, 5.2vw, 1.5rem)`, so
  amounts such as GH₵1,342.00 stay on one line at 360 and 390 pixels.

### frontend/src/pages/seller/SellerInventory.tsx
The SKU column is marked `optional: true`. It is the least needed column on the Stock page, and the table needed its
room to fit at 1024 pixels. Phones and wide screens still show it.

### frontend/src/pages/seller/SellerPromotions.tsx
The "Customer saves" column is marked `optional: true`. The same figure can be worked out from the original and sale
price shown beside it. Phones and wide screens still show it.

### frontend/src/pages/admin/pages.module.css
Touch screens only: `.textLink` (such as "Read and accept it", "All orders" and "View all") and `.linkCell` (the
earnings order links) get the same invisible tap area, 12px above and below. The layout doesn't move.

### frontend/src/pages/sellerCenter/seller-center.css
Touch screens only:
- "Back to marketplace" and the header links are at least 40px high (they were 30px);
- the footer links get an invisible tap area, 12px above and below.

### frontend/src/index.css
A new small helper class, `gf-tap`. On touch screens it gives a small text link or button an invisible tap area,
12px above and below, without moving anything. It has no effect with a mouse.

### frontend/src/components/auth/CustomerAuthForm.tsx
`gf-tap` is added to the "Create one / Sign in" switch and to the "Forgot your password?" link. This form is shared
by the shopper and seller sign-in pages, so both benefit. Only the class names changed.

### frontend/src/components/admin/Choices.tsx and Choices.module.css
The answers to tap in the Add product steps (the same component is used by the admin form):
- Each answer now carries `data-checked` when chosen, `data-disabled` when it can't be changed, and `data-photo`
  when it has a picture. A row with pictures carries `data-photos`.
- The CSS reads these attributes instead of `:has(input:checked)`, `:has(input:disabled)` and `:has(.photo)`. It
  looks exactly the same in current browsers, and now also works in older ones.
- The keyboard focus ring still uses `:has(input:focus-visible)`. In older browsers the radio button shows its own
  focus ring instead, so nothing is lost.

### frontend/src/pages/delivery/DeliveryDashboard.module.css
**Replaced on 2026-12-24:** the rider's Home page was redesigned around the stop to work on now, and the number cards
are gone. The page is described at the top of `DeliveryDashboard.tsx`. What follows is about the old page.

The four number cards on the rider's Home page get 1.75rem of space below them, the same as the space above the
delivery columns. Measured: 28px at 390, 768 and 1280 pixels.

## What was left alone on purpose

- **Chart columns** in Sales & analytics are 9px wide at 30 days on a phone. Each chart has a Table view beside it
  for exact figures, so the columns weren't made bigger.
- **The order tabs** on the seller's Orders page scroll sideways on a phone, as before. All of them can be reached.
- **No new browser features were added.** The site's build already targets browsers from about the last two and a
  half years (Vite's default). Container queries used elsewhere were left as they are.

## Checks run (all actually executed)

| Check | Result |
| --- | --- |
| `npx tsc -b` | Clean |
| `npx eslint .` | Clean |
| `npm test` | 220/220 passed |
| `npm run build` | Built (the large-chunk warning was there before) |

Browser checks of the fixes, in headless Edge with touch emulated where it applies:

- **Tables:** 35 table checks (7 seller pages at 5 tablet widths), all fit.
- **Optional columns:** SKU is hidden at 1024 pixels and shown at 390 and 1440.
- **Tap areas:** a tap 10px above and below still lands on the order number, the text links, the earnings link, the
  footer link, "Create one" and "Forgot your password?".
- **Switches:** 40px on touch, and still 30px with a mouse.
- **Phone number cards:** amounts on one line at 360 and 390 pixels.
- **Back to marketplace:** 40px high.
- **Choices:** the picked answer gets `data-checked` and its tint.
- **Rider Home:** the gap under the cards is 28px at all three sizes.
- **Errors:** none on any page.

The full audit was run again after the fixes: 270 measurements, no sideways scroll, nothing past the screen edge, no
small text boxes, no page errors. It measures each link's own box, not the tap area around it, so it still lists the
small links. The tap-area checks above cover them.
