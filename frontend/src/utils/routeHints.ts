/**
 * Route hints: what the main public pages need first, so a phone can start downloading it before the app's main
 * script has even arrived. The build (vite.config.ts routeHints) turns this list into a small script that runs first
 * on every page: for the address being opened, it asks for that page's own code and styles, and its main picture.
 * Without it, a page's code is only requested once the main script has downloaded and run, and its picture once the
 * page has drawn: two waits in a row, which on a slow phone add up to about a second.
 *
 * The pages draw their pictures from the same constants below, so the early request and the <img> ask for exactly
 * the same file (responsiveImage picks it from the same srcset and sizes) and the browser downloads it once.
 * A hint can also name the page's first API read (`data`, $1 being the address's first bracketed part): the script
 * starts it and frontApisRoute/earlyRead.ts hands its answer to the page's own request.
 * Only fixed pictures belong here: the home slider's pictures are chosen in Admin, so the home page has no hint.
 * No imports beyond utils/links.ts, which has none: vite.config.ts loads this file at build time.
 */
import { responsiveImage } from "./links.ts";

/** The Vendors page's banner photo (pages/VendorDirectory.tsx). */
export const VENDOR_HERO = { url: "/content/hero-seller-market.jpg", width: 960, sizes: "(max-width: 767px) 38rem, 46rem" } as const;
/** A picture to ask for early: the same href, srcset and sizes the page's <img> or CSS background uses. */
export interface HintImage { href: string; srcset?: string; sizes?: string }
export interface RouteHint {
  /** The addresses it covers, as a regular expression over location.pathname. */
  path: string;
  /** The page's module (as in App.tsx's lazyPage imports), from src/. */
  page: string;
  image?: HintImage;
  /** The page's first API read, without /api, exactly as the page asks for it; $1 is `path`'s first group. */
  data?: string;
}

const picture = ({ url, width, sizes }: { url: string; width: number; sizes: string }): HintImage => {
  const { src, srcSet } = responsiveImage(url, width, sizes);
  return { href: src, ...(srcSet && { srcset: srcSet, sizes }) };
};

export const ROUTE_HINTS: readonly RouteHint[] = [
  { path: "^/products/?$", page: "pages/Product.tsx" },
  { path: "^/category/[^/]+/?$", page: "pages/Product.tsx" },
  // productsApi.get asks /products/:id with the address's id or slug, as the address writes it.
  { path: "^/products/([^/]+)/?$", page: "pages/ProductPage.tsx", data: "/products/$1" },
  { path: "^/vendors/?$", page: "pages/MarketplaceVendors.tsx", image: picture(VENDOR_HERO) },
  { path: "^/vendors/[^/]+/?$", page: "pages/MarketplaceVendors.tsx" },
  // The first featured card's photo (pages/deals.css), the copy the CSS image-set picks for the screen's density.
  { path: "^/deals/?$", page: "pages/FlashDeals.tsx", image: { href: "/content/optimized/offers-fresh-640.webp", srcset: "/content/optimized/offers-fresh-640.webp 1x, /content/optimized/offers-fresh-1280.webp 2x" } },
  { path: "^/categories/?$", page: "pages/Categories.tsx" },
  { path: "^/search/?$", page: "pages/SearchResults.tsx" },
  { path: "^/cart/?$", page: "pages/Cart.tsx" },
];
