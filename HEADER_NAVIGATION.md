# Header navigation: All Products, the category row and its drop-downs

Built 22 December 2026 on the branch `feature/nav-row`. It replaces the header's old links (All Categories, Fresh Produce, Groceries, Vendors, Deals) with one row:

**All Products** | Vendors · Deals · Vegetables & Herbs · Fresh Fruits · … · Bakery & Snacks

- **All Products** is a fixed green button on the left. It opens `/products`, the full listing from every approved seller, and has no drop-down.
- The rest of the row scrolls sideways (trackpad, swipe, or the arrows). It shows Vendors (`/vendors`), Deals (`/deals`), then every active main category from the database, in the store's order. A category an admin switches off leaves the row.
- Each category has a wide drop-down, laid out like the owner's example (changed the same day, see "Grid layout" below):
  - It opens as one panel under the whole row, as wide as the row. On top are the category's name and "View all ‹category›".
  - A category with two or more subcategories shows one column per subcategory: an upper-case heading (a link to that subcategory), with its product types listed underneath, one per ruled line. For example, Grains, Cereals & Legumes shows RICE & GRAINS (Rice, Maize…), BEANS & LEGUMES and NUTS, SEEDS & DRIED FRUITS.
  - The columns sit in a grid. More subcategories add more rows of columns, so the panel's height follows what the category holds: Packaged Foods (6 subcategories) is taller than Grains (3).
  - A category with only one subcategory spreads that one's product types across the columns. For example, Vegetables & Herbs shows Tomatoes, Onions, Peppers, and so on.
  - On a phone the grid becomes one column and the panel scrolls inside itself.
- On phones the same row sits under the search box. The tablet ☰ menu is unchanged. The phone bottom bar has since changed: see `PHONE_NAVIGATION.md`.
- The product listing cards (`/products`, vendor stores, promotions) now show the same stock line as the home page cards: "18 in stock", "Only 3 left", "Out of stock", or the pre-order's state.

Every link goes to a page that already existed. No page, category, route or package was added.

## What the owner decided

| Question | Answer |
| --- | --- |
| Fresh Produce and Groceries links | Remove both. They opened the same pages as Vegetables & Herbs and All Products. |
| What a drop-down lists | Subcategories; when there is only one subcategory, its product types. Every main category gets one. |
| How a drop-down looks | Like the owner's example picture: a wide panel with a grid of columns, each subcategory a heading with its product types under it; the number of subcategories sets the height. |
| Phones and tablets | The row everywhere: in the header on tablets and computers, under the search box on phones. |
| Stock on listing cards | Yes, the same as on the home page. |
| The old All Categories panel | Deleted (it is replaced by the row and its drop-downs). |

## How it behaves

**Opening and closing**

- **Mouse:**
  - Resting on a category for 0.12 s opens its drop-down. Passing over the row quickly opens nothing.
  - Leaving closes it after 0.25 s, so the pointer can move down into it.
  - Moving from one category to the next switches after 0.09 s, so a pointer heading down into the panel at a slant doesn't switch it.
- **Chevron button:** a click opens the drop-down and keeps it open when the mouse leaves. A second click closes it. A category closed this way stays closed until the pointer leaves it.
- **Touch:** only the chevron opens a drop-down. Swiping along the row just scrolls it, and tapping a category's name opens its page.
- **Keyboard:**
  - Enter, Space or ↓ on a chevron opens the drop-down and moves to its first link.
  - ↑ and ↓ move between the links.
  - Escape closes it and returns focus to the chevron.
  - Tab moves on to the next category, and Shift+Tab goes back to the chevron.
- **Closing:** it also closes on a click or tap elsewhere, when a link is followed, when the page changes, when the row is scrolled sideways, or when its category scrolls out of sight.

**Position.** The drop-down is drawn at the top level of the page, outside the scrolling row, so the row can never cut it off. It hangs from the row's lower edge and runs from the left of All Products to the right end of the row, kept 8 px inside the window on both sides. It stays above the header (layer 45; the header is 40). Its height is whatever its columns need; on a short window it scrolls inside itself.

**Blurred page.** While a drop-down is open, the page below the row is softly blurred (5 px) with a very light white veil (8%), not darkened; the header stays clear. The veil (`.nav-drop-veil`, layer 44, under the panel) starts at the row's lower edge and moves with it. A click or tap on the blurred page only closes the drop-down: the veil takes that click, so it never reaches a link hidden under it. It fades in over 0.18 s (no fade when reduced motion is asked for). Added 22 December 2026 at the owner's request.

**Grid layout.** The columns use `grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr))`: four columns on a computer (1240 px row), three on a 900 px tablet, one on a phone. Each subcategory column is an upper-case heading (it shows a › when pointed at) and its product types, each on a line with a thin rule under it, like the example.

**Arrows.** The arrows show only on tablets and computers, and only when there is more to see in that direction. Each press slides the row by three quarters of its width. The edges fade where links are hidden. The current page's category is scrolled into view.

**Data and load on the system**

- **Categories:** `GET /api/categories`, the list the home page and filters already use. It is fetched once per page load and cached by the CDN. Until it answers, the built-in 11 main categories show, so the row never jumps.
- **Product types:** `GET /api/product-types`, the list the tablet and phone menus already use. It is fetched only the first time the pointer or keyboard reaches the row, then shared and kept for the page load. A visit that never uses the row makes no extra request.
- **Scrolling:** the row re-renders only when an arrow appears or disappears, not on every scroll event. While a drop-down is open, it is moved by writing its position directly, without a re-render.
- **Size:**

  | Part | Change |
  | --- | --- |
  | Shared JavaScript file | +0.43 kB (+0.35 kB compressed) |
  | Shared stylesheet | −0.34 kB (the old panel's styles removed) |
  | Listing page (`Product`) | Unchanged |

  These are measured against the same build of `main`. The grid layout then added 1.03 kB of JavaScript and 0.84 kB of styles to the shared files.

## Files

### Created

| File | What it is |
| --- | --- |
| `frontend/src/components/navbar/CategoryNav.tsx` | The row. Its parts are listed below. |
| `HEADER_NAVIGATION.md` | This document. |

**Inside `CategoryNav.tsx`**

- **Props:** `place` is `"bar"` (in the header, tablets and computers) or `"phone"` (under the phone's search box). `layout/Navbar.tsx` renders one of each on pages that have the phone layout, and the stylesheet shows the right one for the screen size.
- **Data:**
  - `useStoreCategories` provides the active main categories.
  - `useProductTypes(wanted)` loads the subcategories and product types once the row is first used.
  - `categoryMenu` (in `utils/categoryMenu.ts`) joins the two.
  - The `inside` map holds each category's subcategories with their product types (the panel's columns); `hasLinks` says whether a category has anything to show.
- **State:**
  - `opened`: which category is open, whether by hover or click, and on which page. A drop-down opened on one page is closed on the next without an extra effect.
  - `wanted`: whether to load the product types.
  - `ends`: which arrows to show.
- **Helpers:**
  - `itemOf` and `toggleOf` find a category's place in the row and its chevron.
  - `hoverIn` and `hoverOut` handle mouse rest and leave (touch is ignored).
  - `toggle` handles the chevron.
  - `onToggleKey` and `onPanelKey` handle the keyboard.
  - `slide` moves the row for the arrows.
- **Effects:**
  - Measuring for the arrows, which also closes the drop-down when the row is scrolled.
  - Bringing the current category into view.
  - Placing the drop-down (left edge, width, top and greatest height, from the row) and keeping it placed while the page scrolls.
  - Closing on an outside press or Escape.
- **Accessibility:**
  - The row is a `<nav>` named "Shop" (on phones, "Shop by category").
  - Each chevron has `aria-expanded` and `aria-controls` and is named "What is in ‹category›".
  - The current page's link has `aria-current="page"`.
  - The arrow buttons are skipped by Tab, because keyboard users reach every link by tabbing.

### Changed

| File | Change |
| --- | --- |
| `frontend/src/layout/Navbar.tsx` | The header now renders `<CategoryNav place="bar" />` where the old links were, and `<CategoryNav place="phone" />` under the phone search box (only on pages with the phone layout). Removed: the `CategoriesDropdown` import, the Fresh Produce, Groceries, Vendors and Deals links (Vendors and Deals are now in the row), and the `linkClass` helper they used. The header comment describes the row. |
| `frontend/src/components/navbar/navConfig.ts` | `navCatalogLinks` (Fresh Produce, Groceries) is replaced by `allProductsPath = "/products"`. `navCatalogPaths` is now `[allProductsPath]`, so `AppLayout` still loads the All Products list in a quiet moment after the page loads, as it did for Groceries. The Vegetables & Herbs list is no longer loaded this way, which saves one background request per visit. It still loads ahead when the mouse rests on its link (`useCatalogPrefetch` does that for any catalogue link). |
| `frontend/src/hooks/useCatalogPrefetch.ts` | Comment only: `paths` is now the header's All Products. |
| `frontend/src/layout/navbar.css` | **Removed:** the old All Categories panel's rules (`.nav-mega*` panel parts, `.nav-backdrop`, `.nav-links`, `.nav-categories`), including their entries in the reduced-motion rule. The rules the tablet and phone accordion still uses are kept: `.nav-mega-label`, `.nav-mega-count`, `.nav-mega-photo` and `.nav-acc-*`.<br>**Added:** `.nav-row`, `.nav-all-products`, `.nav-track*` (the scrolling list, links, chevrons and arrows), and `.nav-drop*` (the drop-down).<br>**Screen sizes:** under 768 px the header row hides and the phone row shows; the arrows hide on phones.<br>**Colours:** the header's colour values are now set on `.store-navbar, .nav-row` together, because the phone row sits outside the header element. The existing phone search box is unchanged. |
| `frontend/src/components/card/CatalogProductCard.tsx` | Adds the stock line, using the home card's own helpers: `stockLabel` (the words), `homeSettings(...).lowStockAt` (the admin's low-stock level, 5 by default) and the same icons. It reads `unitStock`, the stock of the option whose price is shown, and falls back to `stock` for older listings. Every card has the line, so prices and buttons stay level across a row. It imports `productCard.css` for the line's colours. The header comment explains it. The file's byte-order mark is kept. |
| `frontend/src/pages/market.css` | One rule, `.catalog-stock`, for the line's spacing on the listing card. |
| `frontend/src/components/navbar/useMenuCategories.ts`, `frontend/src/utils/categoryMenu.ts` | Comment only: these now serve `CategoryNav` instead of `CategoriesDropdown`. |
| `PRODUCT_TYPES.md` | The "All Categories menu" section is now "The category menus", describing the row's drop-downs. The file table names `CategoryNav.tsx`. |

### Deleted

| File | Why |
| --- | --- |
| `frontend/src/components/navbar/CategoriesDropdown.tsx` | The All Categories panel. The row and its drop-downs replace it, as agreed. Nothing else imported it. |

### Not changed

- **Backend:** no file changed. There is no new endpoint, model, index or migration, and no database change.
- **Pages and routes:** none added or changed.
- **Other parts of the navigation:**
  - `MobileMenu`, `CategoryAccordion` (the tablet ☰ menu; phones have had the Categories page, `pages/Categories.tsx`, since December 2026) and `MobileBottomNav` are unchanged.
  - The home page's Shop by Category row is unchanged.
  - The search box and its phone behaviour are unchanged. The check for when the phone search box scrolls under the header measures the search field itself, so the taller search area does not affect it.
- **Stock on the server:** the stock line is information only. The basket and checkout still check stock on the server.
- **Security:** no secrets, keys or private data are involved. Every request the row makes reads a public list.

## Header spacing (22 December 2026)

At the owner's request the header has a little more room above and below:

| Part | Before | After |
| --- | --- | --- |
| Top bar on computers (logo, search, buttons) | 62 px tall, 8 px padding | 68 px tall, 11 px padding |
| Search box on computers | 38 px | 42 px |
| Category row | 0 px above, 6 px below | 2 px above, 10 px below |
| Phone category row | 0 px above, 9 px below | 2 px above, 10 px below |

The sticky header is now 115 px on computers (was 103) and 123 px on tablets (was 117); the phone header is unchanged (65 px). Pages that jump to a section keep it clear of the header, so these offsets were raised: Deals 100 → 132 px, the product list's results 110 → 128 px, product reviews 120 → 132 px, the seller directory's results 112 → 128 px. Checked in the browser at 1440 px and 900 px: each section lands below the header.

## Delivery partner application on its own page (22 December 2026)

The owner asked that applying to deliver happen away from the customer store, on a page that shows only what has to be filled in.

- **Routes:** `/delivery-partner/apply` and `/delivery-partner/status` keep their addresses, so every existing link still works: the home page's services box, the footer, the Seller Center and the delivery sign-in page. They now sit outside the store layout (`AppLayout`), in a new `layout/DeliveryOnboardingLayout.tsx`.
- **What the layout leaves out:** the store header, search, category row, basket, footer and the phone bottom bar.
- **What the layout shows:** a slim header with the GreenFarm logo (back to the store), the page's name ("Delivery partner application" or "Application status"), Sign in (`/delivery-partner/login`) and Exit (back to the store). It uses the seller application's header styles (`ob-` and `sc-` classes), so both applications look alike.
- **The application page (`pages/delivery/DeliveryApply.tsx`):** a heading, a short "Have these ready" box, then the form, in one centred column. Removed from this page: the green "Bring fresh groceries to your neighbours" banner with its three perks, and the "Your journey to delivering" steps sidebar. The home page's delivery partner box still does that promotion. After sending, the page shows the reference code as before.
- **Unchanged:** `ApplicationForm`, `ApplicationStatusCard`, `DeliveryStatus`, the delivery API and the backend.

| File | Change |
| --- | --- |
| `frontend/src/layout/DeliveryOnboardingLayout.tsx` | New: the layout described above. |
| `frontend/src/App.tsx` | Moves the two routes out of the store layout into the new one (loaded on demand, like the seller one). |
| `frontend/src/pages/delivery/DeliveryApply.tsx` | Only the heading, the "Have these ready" box and the form, or the status card after sending. The `Intro` and `Steps` parts and their icons are removed. |
| `frontend/src/pages/delivery/DeliveryApply.module.css` | Rewritten for one centred column (52rem wide at most). The banner, perks and sidebar styles are removed. |

**Checked in the browser** at 1440 px and 390 px:

- The page has no store header, category row, footer, bottom bar or sales banner.
- It has its own header (Sign in, Exit) and the heading "Delivery partner application".
- The store footer's link opens it.
- A full application filled in on the page was sent and showed its reference code.
- The status page uses the same layout.
- Exit goes back to the store.

## Footer text sizes (22 December 2026)

At the owner's request the footer's type is one step smaller. Only `frontend/src/layout/footer.css` and the logo size in `frontend/src/layout/Footer.tsx` changed; the links, layout and colours are the same.

| Part | Before | After |
| --- | --- | --- |
| GreenFarm wordmark | 28.8 px (phones 24.8 px) | 23.2 px (phones 20.8 px) |
| Logo tile beside it | 52 px | 44 px |
| Intro text | 15 px | 13 px |
| Column headings (Shop, My Account…) | 17 px, 25.6 px icons | 15 px, 20.8 px icons |
| Links | 14 px | 13 px |
| Contact details / their labels | 14 px / 12 px | 13 px / 11 px |
| Get the App button | 13 px | 12 px |
| Bottom line (copyright, policies, promises) | 13 px | 12 px |

Spaces between links and the contact icon tiles are a little smaller to match. On phones each footer link keeps its tap height (36 px).

## Checks run (22 December 2026, results as printed)

| Check | Result |
| --- | --- |
| Frontend type check (`npx tsc -b`) | Exit 0, no errors |
| Frontend lint (`npx eslint .`) | Exit 0, no errors or warnings |
| Frontend tests (`npm test`) | 220 tests, 220 pass, 0 fail |
| Production build (`npm run build`) | Succeeded. The usual warning that the shared file is over 500 kB was already there before this change. |
| Header walk-through in Edge | 49 checks, 49 passed, page errors `[]`. After the grid layout: 54 checks, 54 passed. After the blur and the smaller footer: 62 checks, 62 passed. After the header spacing and the delivery application page: 75 checks, 75 passed, page errors `[]` |
| Home page walk-through in Edge (regression) | All passed, page errors `[]` |
| Backend suite | Not run: no backend file changed |

The walk-through runs the built site against a temporary in-memory database. It checks the following.

**Computer**

- The row's order:
  - All Products first, green, outside the scrolling part, opening `/products`, with no chevron.
  - Then Vendors, Deals and the 11 active categories in the store's order.
- Fresh Produce, Groceries and All Categories are gone.
- The row is one line.
- Product types are not requested before the row is used, and are requested once after.

**Drop-downs**

- Grains shows its 3 subcategories as 3 columns of headings (`?subcategory=`), with their product types under them (`?type=`), in a grid of 4 columns, and View all.
- Packaged Foods (6 subcategories) makes a taller panel than Grains (500 px against 312 px), still inside the window.
- Vegetables & Herbs (one subcategory) spreads its product types across 4 columns.
- The drop-down hangs from the row's lower edge, exactly as wide as the row, and is not covered by anything.
- It stays open while the pointer is in it and closes when the pointer leaves.
- Passing over quickly opens nothing.
- Following a link opens the page, closes the drop-down and marks the category as current.

**Chevron and keyboard**

- A drop-down opened with the chevron stays open after the mouse leaves, and a click elsewhere closes it.
- Closed with the chevron, it stays closed while the mouse is still on it.
- Enter opens it and focuses the first link; ↓ moves to the next.
- Escape closes it and returns focus to the chevron.
- Tab moves on to the next category.

**Arrows (at 1100 px)**

- The forward arrow shows first; pressing it slides the row and brings the back arrow.
- At the end, the forward arrow goes.
- The last category's drop-down stays inside the window.
- Scrolling the row closes an open drop-down.

**Tablet (900 px):** the row is in the header and the phone row is hidden.

**Phone (390 px, touch)**

- The row is under the search box, with no arrows and the same links.
- A swipe scrolls the row and opens nothing.
- A tap on a chevron opens a drop-down inside the screen, in one column.
- A tap elsewhere closes it.

**Listing:** on `/products`, All Products is marked as current. Every card has a stock line: Tomato "18 in stock", Onion "Only 3 left", Mango "Out of stock". Prices stay level across each row of cards.

**Blur:** while a drop-down is open the page below the row is blurred (5 px) with an 8% white veil, from the row's lower edge to the bottom of the window; the header stays clear; the blur goes when the drop-down closes; a click where the hero's /products button sits under the blur closes the drop-down and the page stays on /.

**Footer:** the measured sizes are wordmark 23 px, intro 13 px, headings 15 px, links 13 px, contact details 13 px (labels 11 px), bottom line 12 px; phone footer links are still at least 35 px tall to tap.

**Every screenshot:** no sideways scrolling, and every element id is used once.

**Fixed during the work**

- **Test fault:** the first run looked for the categories in the server's alphabetical order. The row correctly uses the store's order, so the test was corrected.
- **Behaviour fault:** a drop-down shut by scrolling the row did not reopen until the mouse left the category and came back. A resting mouse now reopens it.
- **Efficiency:** the arrow check re-rendered the row on every scroll event. It now re-renders only when an arrow appears or disappears.
