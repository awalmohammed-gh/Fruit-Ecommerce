/**
 * The vendors page redesign 2 (the owner's picture, 2026-12-26): the order of its parts, the search that covers what
 * stores sell, "Clear filters", and the official store's cover. Pure functions and the source files; no browser.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { storeCover, withStoreDefaults } from "../src/utils/officialStore.ts";

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("the page runs banner, promises, toolbar, featured stores, all stores, pages, then the selling strip", () => {
  const page = read("pages/VendorDirectory.tsx");
  const order = ['className="vendor-hero"', 'className="vendor-promises"', 'className="vendor-toolbar"', "<FeaturedStores", 'id="vendor-results"', "<VendorPagination", 'className="vendor-recruit"']
    .map((part) => page.lastIndexOf(part));
  assert.ok(order.every((at) => at > 0), String(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.doesNotMatch(page, /Navbar|Footer/, "the layout keeps the navbar and footer");
});

test("Clear filters empties the address, and is off while nothing is set", () => {
  const page = read("pages/VendorDirectory.tsx");
  assert.match(page, /className="vendor-clear" disabled=\{!anythingSet\} onClick=\{\(\) => setParams\(new URLSearchParams\(\)\)\}/);
  assert.match(page, /const anythingSet = filtered \|\| Boolean\(sort\) \|\| page > 1;/);
});

test("the search says it covers what stores sell, as the server does", () => {
  assert.match(read("pages/VendorDirectory.tsx"), /aria-label="Search stores by name, product or category"/);
  const server = readFileSync(new URL("../../backend/services/publicVendors.ts", import.meta.url), "utf8");
  assert.match(server, /\{ businessCategory: text \}, \{ _id: \{ \$in: await sellersSelling\(text\) \} \}/);
});

test("GreenFarm's own store gets the market photo and its default details; other stores show what they saved", () => {
  const official = { slug: "greenfarm", name: "GreenFarm", verified: true, official: true };
  assert.equal(storeCover(official), "/content/market-hero.jpg");
  assert.equal(storeCover({ ...official, coverImage: "https://example.test/own.jpg" }), "https://example.test/own.jpg");
  const seller = { slug: "asante", name: "Asante", verified: false };
  assert.equal(storeCover(seller), "");
  assert.equal(withStoreDefaults(seller), seller);
  assert.equal(withStoreDefaults(official).location, "Accra, Ghana");
});
