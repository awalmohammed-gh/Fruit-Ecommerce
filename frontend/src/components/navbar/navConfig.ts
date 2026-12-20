/** Shared storefront navigation for desktop and mobile menus. */
export const navLinks = [
  { name: "Home", path: "/" },
  { name: "Products", path: "/products" },
  { name: "Vendors", path: "/vendors" },
  { name: "Deals", path: "/deals" },
  { name: "Sell on GreenFarm", path: "/sell" },
];

/** The navbar's Fresh Produce and Groceries links; their lists load ahead (hooks/useCatalogPrefetch.ts). */
export const navCatalogLinks = { freshProduce: "/category/vegetables-herbs", groceries: "/products" } as const;
export const navCatalogPaths = Object.values(navCatalogLinks);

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

export function activeMobileTab(path: string, search: string) {
  if (path === "/") return "home";
  if (/^\/category(\/|$)/.test(path) ||
    (path === "/products" && new URLSearchParams(search).has("category"))) return "categories";
  if (/^\/(products|search)(\/|$)/.test(path)) return "products";
  if (/^\/vendors(\/|$)/.test(path)) return "vendors";
  if (/^\/deals(\/|$)/.test(path)) return "deals";
}

// Shared open/close animation for navbar dropdown panels.
export const dropdownPanel = (open: boolean) =>
  `transition duration-200 ease-out ${
    open
      ? "opacity-100 translate-y-0 scale-100 visible"
      : "opacity-0 -translate-y-1 scale-95 invisible pointer-events-none"
  }`;
