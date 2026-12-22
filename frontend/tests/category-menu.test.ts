/** The category menus: which categories they list, what is inside each and where the links lead. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogQuery, changeCatalogFilter } from "../src/utils/catalogFilters.ts";
import { categoriesPath, categoryMenu, productCount, shelfPath, stockedFirst } from "../src/utils/categoryMenu.ts";
import type { ProductType } from "../src/utils/productTypes.ts";

const main = (slug: string, name: string) => ({ slug, name, description: "", photo: `/${slug}.jpg`, productCount: 7 });
const type = (code: string, name: string, subcategory: string): ProductType => ({ code, name, subcategory, units: [], sizes: ["weight"], item: "piece", words: [], presets: [] });
const categories = [main("fresh-fruits", "Fresh Fruits"), main("grains", "Grains & Legumes"), main("gift-hampers", "Gift hampers")];
const catalogue = {
  subcategories: [
    { code: "fruits", name: "Fruits of every kind", category: "fresh-fruits" },
    { code: "rice-grains", name: "Rice & Grains", category: "grains" },
    { code: "beans", name: "Beans", category: "grains" },
    { code: "hidden-part", name: "Part of a hidden category", category: "switched-off" },
  ],
  types: [
    type("mangoes", "Mangoes", "fruits"), type("fruits-other", "Something else", "fruits"),
    type("rice", "Rice", "rice-grains"), type("maize", "Maize", "rice-grains"), type("cowpeas", "Cowpeas", "beans"), type("lost", "Lost", "hidden-part"),
  ],
};
const menu = categoryMenu(categories, catalogue, { fruits: { count: 7 }, "rice-grains": { count: 4 }, beans: { count: 0 } });

test("the menu lists the main categories, each with its subcategories and their products", () => {
  assert.deepEqual(menu.map((entry) => [entry.name, entry.groups.map((group) => [group.name, ...group.items.map((item) => item.name)])]), [
    ["Fresh Fruits", [["Fruits of every kind", "Mangoes"]]],
    ["Grains & Legumes", [["Rice & Grains", "Rice", "Maize"], ["Beans", "Cowpeas"]]],
    ["Gift hampers", []],
  ], "without the sellers' \"Something else\" and nothing from a category that is switched off");
});

test("each category and subcategory has its own count, as far as it is known", () => {
  const counts = (entries: typeof menu) => entries.map((entry) => [entry.count, ...entry.groups.map((group) => group.count)]);
  assert.deepEqual(counts(menu), [[7, 7], [7, 4, 0], [7]]);
  assert.deepEqual(counts(categoryMenu(categories, catalogue)), [[7, null], [7, null, null], [7]]);
  assert.deepEqual([0, 1, 2].map(productCount), ["0 products", "1 product", "2 products"]);
});

test("each link leads to its own products", () => {
  assert.deepEqual(menu.map((entry) => entry.path), ["/category/fresh-fruits", "/category/grains", "/category/gift-hampers"]);
  assert.deepEqual(menu[1]!.groups.map((group) => group.path), ["/category/grains?subcategory=rice-grains", "/category/grains?subcategory=beans"]);
  assert.equal(menu[1]!.groups[0]!.items[0]!.path, "/category/grains?type=rice");
  assert.equal(shelfPath("a b", { type: "c&d" }), "/category/a%20b?type=c%26d");
});

test("the Categories page opens on a category and lists what is in stock first", () => {
  assert.deepEqual([categoriesPath(), categoriesPath(null), categoriesPath("a&b")], ["/categories", "/categories", "/categories?show=a%26b"]);
  const items = menu[1]!.groups[0]!.items;
  assert.deepEqual(stockedFirst(items, { maize: { count: 2 } }).map((item) => item.name), ["Maize", "Rice"]);
  assert.deepEqual(stockedFirst(items, null), items, "in the usual order when that isn't known");
});

test("without the product types the main categories still work", () => {
  assert.deepEqual(categoryMenu(categories, null).map(({ name, path, groups }) => [name, path, groups.length]),
    [["Fresh Fruits", "/category/fresh-fruits", 0], ["Grains & Legumes", "/category/grains", 0], ["Gift hampers", "/category/gift-hampers", 0]]);
});

test("the address says what is listed, and another category starts afresh", () => {
  const params = new URLSearchParams("category=grains&type=rice&sort=name&page=3");
  assert.deepEqual([catalogQuery(params).type, catalogQuery(params).subcategory], ["rice", undefined]);
  assert.equal(changeCatalogFilter(params, "category", "fresh-fruits").toString(), "category=fresh-fruits&sort=name");
  assert.equal(changeCatalogFilter(params, "type", "").toString(), "category=grains&sort=name");
});
