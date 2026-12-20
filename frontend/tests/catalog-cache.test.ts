/**
 * Tests for the catalogue's short memory of product lists (src/utils/catalogCache.ts) and the request builder the
 * products page and loading ahead share (src/utils/catalogFilters.ts browseQuery, catalogKey, catalogTarget).
 * Pure functions with a test clock, no browser.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { FRESH_MS, KEEP_MS, MAX_LISTS, createCatalogCache } from "../src/utils/catalogCache.ts";
import { browseQuery, catalogKey, catalogTarget } from "../src/utils/catalogFilters.ts";

const clock = () => { let time = 1_000_000; return { now: () => time, pass: (ms: number) => { time += ms; } }; };

test("a list is requested once: repeat visits and loads ahead share one answer while it is fresh", async () => {
  const time = clock(); const cache = createCatalogCache(time.now);
  let requests = 0; const load = async () => ({ page: ++requests });
  // Loaded ahead and opened at the same moment: one request.
  cache.prefetch("fruit", load);
  assert.deepEqual(await cache.remember("fruit", load), { page: 1 });
  time.pass(FRESH_MS - 1);
  assert.deepEqual(await cache.remember("fruit", load), { page: 1 });
  assert.equal(requests, 1);
  // Older than 30 seconds: shown at once (peek) and fetched again behind it.
  time.pass(2);
  assert.deepEqual(cache.peek("fruit"), { page: 1 });
  assert.deepEqual(await cache.remember("fruit", load), { page: 2 });
  assert.equal(requests, 2);
});

test("a failed request keeps the older list; very old lists are not shown", async () => {
  const time = clock(); const cache = createCatalogCache(time.now);
  await cache.remember("fruit", async () => "first");
  time.pass(FRESH_MS + 1);
  await assert.rejects(cache.remember("fruit", async () => { throw new Error("offline"); }), /offline/);
  assert.equal(cache.peek("fruit"), "first");
  // A list that failed with nothing older to fall back on leaves nothing behind.
  await assert.rejects(cache.remember("milk", async () => { throw new Error("offline"); }));
  assert.equal(cache.peek("milk"), undefined);
  cache.prefetch("bread", async () => { throw new Error("offline"); }); // no unhandled rejection
  time.pass(KEEP_MS);
  assert.equal(cache.peek("fruit"), undefined);
});

test("at most 40 lists are kept, the least recently used leaving first", async () => {
  const cache = createCatalogCache(clock().now);
  for (let index = 0; index <= MAX_LISTS; index++) await cache.remember(`list-${index}`, async () => index);
  assert.equal(cache.peek("list-0"), undefined);
  assert.equal(cache.peek("list-1"), 1);
  assert.equal(cache.peek(`list-${MAX_LISTS}`), MAX_LISTS);
});

test("a link loaded ahead makes the same request as the page it opens", () => {
  const origin = "https://shop.test";
  const fresh = catalogTarget("/category/vegetables-herbs", origin)!;
  const page = browseQuery(new URLSearchParams(), { slug: "vegetables-herbs" });
  assert.equal(catalogKey(browseQuery(fresh.params, { slug: fresh.slug }).query), catalogKey(page.query));
  const rice = catalogTarget(`${origin}/products?subcategory=rice-grains`, origin)!;
  assert.equal(rice.slug, undefined);
  assert.equal(browseQuery(rice.params, {}).query.subcategory, "rice-grains");
  // A signed-in customer's saved sort, unless the address names one; search sorts by rating.
  assert.equal(browseQuery(new URLSearchParams(), { savedSort: "price_asc" }).query.sort, "price_asc");
  assert.equal(browseQuery(new URLSearchParams("sort=name"), { savedSort: "price_asc" }).query.sort, "name");
  assert.equal(browseQuery(new URLSearchParams("q=rice"), { search: true, savedSort: "price_asc" }).query.sort, "rating");
  // Only catalogue addresses on this site.
  for (const href of ["/products/local-rice", "/vendors", "https://other.test/products", "/category/a/b", "/cart"]) assert.equal(catalogTarget(href, origin), null, href);
});
