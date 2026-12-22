# Phone navigation, wishlist and badges

Built 22 December 2026 on the branch `feature/phone-navigation`, as the owner asked. Tablets and computers keep their header.

## On phones (under 768 px)

- **Bottom tabs:** Home, Cart, Categories, Wishlist, Account (`components/navbar/MobileBottomNav.tsx`).
- **Badges:** items in the basket, saved products, and new notifications on Account. They change without a refresh.
- **Top:** only the search box, 68 px high, which stays at the top while the page scrolls. No logo, bell, basket or account button. The row of links (All Products, Vendors, Deals, categories) is on tablets and computers only (the owner's decision the same day): on phones the Categories tab leads to the categories, and the home page and footer link to All Products, Vendors and Deals.
- **Account:** signed in, it opens the account menu above the tabs; signed out, it goes to sign in and back.
- Checkout and the sign-in pages have neither the search box nor the tabs, as before.

## Category circles removed (all screen sizes)

The "Shop by Category" circles on the home page and the same circles on the products page are gone: the header row and the Categories tab already lead there. Old button links to `#categories` open `/categories`. The products page still changes category under Filters → Departments. The photo tiles under "Explore our services" stay.

## Wishlist (all screen sizes)

- A heart on every product card and "Save to wishlist" on the product page. `/wishlist` lists the saved products, newest first, at today's price and stock.
- Signed out: pressing a heart leads to sign in and back, and the product is then saved.
- A product the shop stops showing leaves the list and the count, and is back if it is sold again. Up to 200 products each.

| Address | What it does (customer sign-in needed) |
| --- | --- |
| `GET /api/wishlist` | `{ ids }`: the saved products the shop shows |
| `GET /api/wishlist/products` | The same as product cards |
| `PUT /api/wishlist/:productId` | Save (404 if the shop doesn't show it, 409 past the limit) |
| `DELETE /api/wishlist/:productId` | Remove |

Saving and removing share a budget of 120 per 15 minutes per account. **New collection** `wishlistitems` with one unique index, `{ user: 1, product: 1 }`. No existing data is changed.

## Notifications page

`/notifications` (in the customer account) shows the same list as the bell, because phones no longer have the bell. Both use `components/notifications/NotificationList.tsx` and share one store, so there is one poll and one count. The switches are still at `/account/notifications`.

## Tests

`backend/tests/wishlist.test.ts`, `frontend/tests/phone-tabs.test.ts`; `/wishlist` and `/notifications` are in the page lists (`vercel.json`, robots, SEO).
