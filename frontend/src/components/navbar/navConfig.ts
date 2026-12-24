/** Shared storefront navigation for desktop and mobile menus. */
export const navLinks = [
  { name: "Home", path: "/" },
  { name: "Products", path: "/products" },
  { name: "Vendors", path: "/vendors" },
  { name: "Deals", path: "/deals" },
  { name: "Sell on GreenFarm", path: "/sell" },
];

/** The header's All Products button (components/navbar/CategoryNav.tsx): the full listing of every approved seller. */
export const allProductsPath = "/products";
/** Lists loaded ahead so the header's All Products opens at once (hooks/useCatalogPrefetch.ts). */
export const navCatalogPaths = [allProductsPath];

export const phoneViewport = "(width < 768px)";

// Which store chrome a page gets. Sign-in pages stand alone; checkout has its own header; the driver application
// pages keep the regular header without the phone tabs.
export function storefrontLayout(pathname: string) {
  const path = pathname.toLowerCase().replace(/\/+$/, "") || "/";
  const auth = /^\/(login|forgot-password|reset-password)$/.test(path);
  const checkout = path === "/checkout";
  const portal = /^\/(admin|delivery|delivery-partner)(\/|$)/.test(path);
  return { path, auth, checkout, mobileNavigation: !auth && !checkout && !portal };
}

/** Which of the phone's bottom tabs a page belongs to; none for products, stores and deals, which are reached from the page itself. */
export function activeMobileTab(path: string, search: string) {
  if (path === "/") return "home";
  if (/^\/(category|categories)(\/|$)/.test(path) ||
    (path === "/products" && new URLSearchParams(search).has("category"))) return "categories";
  if (path === "/cart") return "cart";
  if (path === "/wishlist") return "wishlist";
  if (/^\/(account|my-orders|my-address|following|recently-viewed|notifications)(\/|$)/.test(path)) return "account";
}

// Shared open/close animation for navbar dropdown panels.
export const dropdownPanel = (open: boolean) =>
  `transition duration-200 ease-out ${
    open
      ? "opacity-100 translate-y-0 scale-100 visible"
      : "opacity-0 -translate-y-1 scale-95 invisible pointer-events-none"
  }`;
