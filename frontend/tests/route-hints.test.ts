/**
 * Route hints (phone speed, 2026-12-26): the main public pages' code, main picture and first API read are asked for
 * before the app's main script has run. Checks the list against the app (each page is still a separate download, each
 * pattern opens the right addresses), that the pictures asked for are the ones the pages draw, and how the build and
 * the API client use it. Pure functions and source files; the build itself is checked by `npm run build`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ROUTE_HINTS, VENDOR_HERO } from "../src/utils/routeHints.ts";
import { responsiveImage } from "../src/utils/links.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const hintFor = (path: string) => ROUTE_HINTS.find((hint) => new RegExp(hint.path).test(path));

test("each hinted page is still loaded on its own by App.tsx, so it has a chunk to ask for", () => {
  const app = read("src/App.tsx");
  for (const { page } of ROUTE_HINTS) {
    const module = page.replace(/\.tsx$/, "");
    assert.match(app, new RegExp(`lazyPage\\(\\(\\) => import\\("\\./${module.replace("/", "\\/")}"\\)\\)`), page);
  }
});

test("each address opens the hint for its own page, and other pages get none", () => {
  const expected: Record<string, string | undefined> = {
    "/products": "pages/Product.tsx", "/products/": "pages/Product.tsx", "/category/fruits": "pages/Product.tsx",
    "/products/yam": "pages/ProductPage.tsx", "/vendors": "pages/MarketplaceVendors.tsx", "/vendors/lake-farm": "pages/MarketplaceVendors.tsx",
    "/deals": "pages/FlashDeals.tsx", "/categories": "pages/Categories.tsx", "/search": "pages/SearchResults.tsx", "/cart": "pages/Cart.tsx",
    "/": undefined, "/account": undefined, "/admin/orders": undefined, "/products/yam/extra": undefined, "/vendorsx": undefined,
  };
  for (const [path, page] of Object.entries(expected)) assert.equal(hintFor(path)?.page, page, path);
  // Only the vendors directory has its banner photo, not a shop page.
  assert.ok(hintFor("/vendors")?.image);
  assert.equal(hintFor("/vendors/lake-farm")?.image, undefined);
});

test("the pictures asked for early are the ones the pages draw", () => {
  const { src, srcSet, sizes } = responsiveImage(VENDOR_HERO.url, VENDOR_HERO.width, VENDOR_HERO.sizes);
  assert.deepEqual(hintFor("/vendors")?.image, { href: src, srcset: srcSet, sizes });
  assert.match(read("src/pages/VendorDirectory.tsx"), /\{\.\.\.responsiveImage\(VENDOR_HERO\.url, VENDOR_HERO\.width, VENDOR_HERO\.sizes\)\}/);
  // Deals: the first featured card's CSS image-set, the same two copies at the same densities.
  const deals = hintFor("/deals")?.image;
  assert.ok(deals?.srcset);
  const css = read("src/pages/deals.css");
  const [one, two] = deals.srcset.split(", ").map((entry) => entry.split(" ")[0]);
  assert.ok(css.includes(`.offers-featured[data-near] .offers-featured-fresh{background-image:image-set(url('${one}') 1x,url('${two}') 2x)}`));
  assert.equal(deals.href, one);
});

test("the product page's first read is the address the page asks for", () => {
  const hint = hintFor("/products/yam")!;
  const match = "/products/yam".match(new RegExp(hint.path))!;
  assert.equal(hint.data?.replace("$1", match[1]!), "/products/yam");
  assert.match(read("src/frontApisRoute/products.ts"), /get: \(id: string\) => apiRequest<ProductResponse>\(`\/products\/\$\{encodeURIComponent\(id\)\}`\)/);
});

test("the API client takes an early answer only for a plain GET of the same path, once and while fresh", () => {
  const client = read("src/frontApisRoute/client.ts");
  assert.match(client, /response = await takeEarlyRead\(path, options\) \?\? await fetch\(`\$\{baseUrl\}\$\{path\}`/);
  const early = read("src/frontApisRoute/earlyRead.ts");
  assert.match(early, /if \(!early \|\| early\.path !== path \|\| apiBaseUrl !== "\/api"\) return null;/);
  assert.match(early, /Object\.keys\(options\)\.some\(\(option\) => option !== "method"\)\) return null;/);
  assert.match(early, /delete window\.__greenfarmEarlyRead;\r?\n {2}return Date\.now\(\) - early\.at <= EARLY_READ_MS \? early\.response : null;/);
});

test("the build places the hints script before the stylesheet, and the worker stores it", () => {
  const config = read("vite.config.ts");
  assert.match(config, /plugins: \[react\(\), tailwindcss\(\), routeHints\(\), serviceWorker\(\), /);
  assert.match(config, /html\.source = before\.replace\(\/\(<meta name="viewport"\[\^>\]\*>\)\//);
  assert.match(config, /startup\.add\(`\/\$\{hints\}`\)/);
  // The tag it follows comes before Vite's stylesheet link, which would otherwise hold the script back.
  const html = read("index.html");
  assert.ok(html.indexOf('<meta name="viewport"') > 0 && html.indexOf('<meta name="viewport"') < html.indexOf("</head>"));
  // A file from the site: the Content-Security-Policy blocks inline scripts.
  assert.match(read("../vercel.json"), /script-src 'self';/);
});

test("the product breadcrumb stays on one line, so the category name arriving after the product moves nothing", () => {
  const css = read("src/pages/product.css");
  assert.match(css, /\.pd-crumbs \{\r?\n {2}display: flex;\r?\n {2}flex-wrap: nowrap;/);
  assert.match(css, /\.pd-crumbs a \{\r?\n {2}min-width: 0;\r?\n {2}overflow: hidden;\r?\n {2}text-overflow: ellipsis;\r?\n {2}white-space: nowrap;\r?\n\}/);
  assert.match(css, /\.pd-crumbs a:not\(:last-of-type\) \{\r?\n {2}flex-shrink: 0;\r?\n\}/);
  assert.doesNotMatch(css, /\.pd-crumbs \{[^}]*flex-wrap: wrap/);
});
