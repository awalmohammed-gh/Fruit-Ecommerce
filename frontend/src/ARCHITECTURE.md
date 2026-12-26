# GreenFarm frontend architecture

This guide is for developers working on the React frontend. It covers where each feature lives, which shared
components to reuse, and the rules that stop one account's or one seller's data from leaking into another's.
Every source file starts with a header comment that explains it, so open the file for the details.

## Where each area lives

The folders are organised by feature. They don't follow a textbook layout, and they don't need to: add a new file
to the area it belongs to, next to its neighbours.

| Area | Pages | Components and logic |
|---|---|---|
| Marketplace (browse, product, cart, checkout) | `pages/` (Product, ProductPage, Cart, Checkout, FlashDeals, Promotion) | `components/landing`, `components/product`, `components/card`, `components/cart`, `components/Checkout` |
| Vendor discovery | `pages/MarketplaceVendors.tsx`, `VendorDirectory.tsx`, `VendorStore.tsx` | `components/vendor` (shop page parts), `components/common/VendorCard.tsx`, `components/vendor/StoreTile.tsx` (the featured and sponsored rows), `VendorLink.tsx` |
| Customer account | `pages/MyOrders.tsx`, `OrderTracking.tsx`, `CheckoutOrder.tsx`, `Addresses.tsx`, `MyAccount.tsx` | `layout/CustomerAccountLayout.tsx`, `components/settings`, `components/OrderTracking` |
| Seller onboarding (Seller Center) | `pages/sellerCenter` | `pages/sellerCenter/onboarding`, `layout/SellerCenterLayout.tsx`, `layout/SellerOnboardingLayout.tsx` |
| Vendor dashboard (seller workspace) | `pages/seller` | `pages/seller/lib` (navigation, workspace context, activity wording) |
| Platform administration | `pages/admin`, `pages/admin/settings` | `pages/admin/components`, `pages/admin/lib`, `components/admin` |
| Delivery partner portal | `pages/delivery` | `components/Delivery` |
| Authentication | `pages/Login.tsx`, `ForgotPassword.tsx`, `ResetPassword.tsx`, `pages/admin/AdminLogin.tsx`, `pages/delivery/DeliveryLogin.tsx` | `components/auth`, `routes/` (guards), the three auth contexts |
| API services | | `frontApisRoute/`: one file per area, all through `client.ts` |
| Hooks | | `hooks/` (data loading, site content, categories, pricing, viewport) |
| Context providers | | `context/` (customer, admin and partner sessions; cart; addresses; admin preferences) |
| Utilities | | `utils/` (plain functions, most of them tested in `frontend/tests`) |
| App shell and offline support | `App.tsx`, `main.tsx` | `layout/`, `components/pwa`, `pwa/`, `components/seo` |
| First-visit speed | | `utils/routeHints.ts` (what the main public pages need first; `vite.config.ts` builds it into a script that runs before the app), `frontApisRoute/earlyRead.ts` (hands an early API answer to the page) |

## Shared components

Reuse these before writing new ones:

| Need | Component |
|---|---|
| Buttons and inputs (workspaces) | `components/admin/ui.module.css` classes (`ui.button`, `ui.input`, `ui.select`) |
| Search box, select, tabs, segmented choice | `components/admin/Filters.tsx` |
| Modal (workspaces) | `components/admin/Modal.tsx` (`Modal`) |
| Confirmation dialog | Workspaces: `ConfirmDialog` in `components/admin/Modal.tsx`. Storefront and Seller Center: `components/common/ConfirmDialog.tsx` (`look="store"` or `"sellerCenter"`). Never the browser's `confirm()`. |
| Table, with loading, error and empty states | `components/admin/DataTable.tsx` |
| Pagination | `components/admin/Pagination.tsx` (workspaces); `components/vendor/StorePages.tsx` (shop page links); `components/vendor/VendorPagination.tsx` (vendor directory pages) |
| Loading, empty and error states | `components/admin/States.tsx` (workspaces); `components/Delivery/States.tsx` (delivery portal); `components/card/Loading.tsx` and `PageSkeleton.tsx` (storefront) |
| Product cards | `components/card/CatalogProductCard.tsx`, `DealProductCard.tsx`, `ProductCard.tsx` |
| Vendor cards | `components/common/VendorCard.tsx` |
| Status indicators | `components/admin/Badge.tsx` (orders, payment, stock, delivery, applications); `components/Delivery/StatusBadge.tsx` |
| Dashboard layouts | `PageHeader`, `Panel`, `StatCard` and `MiniStat` in `components/admin` |
| Row action menu | `components/admin/ActionMenu.tsx` |
| Toasts | `components/toast/toast.ts` (`toast.success`, `toast.error` and so on) |

## Feature components

Each of these does one job:

- **Vendor registration form:** `pages/sellerCenter/SellerApply.tsx` (the wizard), with each step in
  `pages/sellerCenter/onboarding/steps.tsx` and `finalSteps.tsx`.
- **Vendor profile header:** `components/vendor/StoreCover.tsx` (shop page);
  `pages/admin/AdminVendorDetail.tsx` (admin header).
- **Vendor product listing:** `pages/seller/SellerProducts.tsx` (the seller's own);
  `pages/admin/components/VendorProductsTab.tsx` (admin view).
- **Vendor order table:** `pages/seller/SellerOrders.tsx` (the seller's own);
  `pages/admin/components/VendorOrdersTab.tsx` (admin view).
- **Vendor-specific order details:** `pages/seller/SellerOrderDetail.tsx`;
  `pages/admin/components/OrderDetailsModal.tsx`.
- **Vendor approval interface:** `pages/admin/AdminSellerApplicationDetail.tsx` (applications) and
  `pages/admin/components/VendorProfile.tsx` (suspend, reinstate, trusted seller).
- **Marketplace vendor section:** `components/landing/VendorDiscovery.tsx` (home page) and
  `pages/VendorDirectory.tsx`.
- **Basket:** `pages/Cart.tsx` with `components/cart/` (`CartLine.tsx`, `CartSummary.tsx`, `CartSuggestions.tsx`). One list
  that doesn't name sellers. Which seller each line belongs to is arranged in `utils/sellerGroups.ts`, for checkout.

## Data loading and isolation

The backend authorizes every request. The frontend only decides what to show, and hiding a page or a button is
never the protection. The rules below make sure the screen never shows one owner's data under another owner's name.

1. **Sign-ins live in HTTP-only cookies.** The frontend never stores a token or account details
   (`frontApisRoute/session.ts`). The service worker never stores `/api` responses, and the backend marks them
   `no-store`.
2. **Account changes clear the screen.** When any tab signs in or out, the auth contexts clear the user at once.
   The route guards (`CustomerRoute`, `AdminRoute`, `DeliveryLayout`) then unmount the protected pages, so they load
   afresh for the new account. The client's shared in-flight reads and the toasts are cleared too.
3. **Per-account stores check their owner.** The cart (`CartContext`), the wishlist (`WishlistContext`), the addresses (`AddressContext`) and the
   notification bell (`NotificationStore`) each check that every answer belongs to the signed-in account, and drop
   one that doesn't.
4. **Scope data when a page can switch owner.** `useResource(key, load)` keeps the previous data while a new key
   loads, so tables don't flash. When the key can change to a different owner while the page stays mounted, pass a
   scope: `useResource(key, load, ownerId)`. That covers another account, another seller, or another record reached
   with Back and Forward. Data loaded for one scope is never returned for another (`utils/resourceScope.ts`). A
   `null` scope (nobody signed in, nothing chosen) shows nothing.
5. **Key components by their owner when they hold local state.** For example `<VendorOrdersTab key={vendorId}>`
   and `<SellerWorkspaceProvider key={slug}>`. Then a page number, an open dialog or a half-typed form never carries
   over to the next seller or account.
6. **Never trust IDs from the browser.** A seller slug or record ID in the address is only a lookup key. The
   backend checks membership and permissions on every request (`vendorAuth`, `requirePlatformPermission`).
   `adminCan()` and the seller navigation rules only hide what the server would refuse anyway.

## Conventions

- Every file starts with a header comment: what it is, which feature it belongs to, where it is used, its props
  or API calls, and any security or isolation notes. Important functions get JSDoc.
- Confirm permanent or disruptive actions with a ConfirmDialog, never `window.confirm`.
- Don't rename existing folders or files: imports, routes and history depend on them. Split a large component by
  adding new files beside it.
- Workspace screens use `components/admin` and the admin theme. The storefront uses Tailwind with the `app-*`
  colours from `index.css`. Seller Center uses its own `sc-*` styles. Keep each area's look.
- Tests for plain logic live in `frontend/tests` and run with
  `node --experimental-strip-types --test tests/*.test.ts`.
