/** The category menus: which categories they list, what is inside each, where the links lead and which one is open. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogQuery, changeCatalogFilter } from "../src/utils/catalogFilters.ts";
import { categoryMenu, menuCategoryAt, productCount, shelfPath } from "../src/utils/categoryMenu.ts";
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
const summary = { fruits: { count: 3, cover: "/mango.jpg" }, "rice-grains": { count: 4, cover: "/rice.jpg" }, beans: { count: 0, cover: "" } };
const menu = categoryMenu(categories, catalogue, summary);

test("the menu lists every active subcategory with its products, and a category without any by itself", () => {
  assert.deepEqual(menu.map((entry) => [entry.name, entry.items.map((item) => item.name)]), [
    ["Fresh Fruits", ["Mangoes"]], ["Rice & Grains", ["Rice", "Maize"]], ["Beans", ["Cowpeas"]], ["Gift hampers", []],
  ], "without the sellers' \"Something else\" and nothing from a category that is switched off");
  assert.deepEqual(menu.map((entry) => entry.parent?.name ?? null), [null, "Grains & Legumes", "Grains & Legumes", null]);
});

test("each category has its own count and picture, as far as they are known", () => {
  assert.deepEqual(menu.map((entry) => [entry.count, entry.photo]), [[7, "/fresh-fruits.jpg"], [4, "/rice.jpg"], [0, "/grains.jpg"], [7, "/gift-hampers.jpg"]],
    "a whole main category has that one's; a part without products borrows its picture");
  assert.deepEqual(categoryMenu(categories, catalogue, null).map((entry) => [entry.count, entry.photo]), [[7, "/fresh-fruits.jpg"], [null, "/grains.jpg"], [null, "/grains.jpg"], [7, "/gift-hampers.jpg"]]);
  assert.deepEqual([0, 1, 2].map(productCount), ["0 products", "1 product", "2 products"]);
});

test("each link leads to its own products", () => {
  assert.deepEqual(menu.map((entry) => entry.path), ["/category/fresh-fruits", "/category/grains?subcategory=rice-grains", "/category/grains?subcategory=beans", "/category/gift-hampers"]);
  assert.equal(menu[1]!.items[0]!.path, "/category/grains?type=rice");
  assert.equal(menu[1]!.parent!.path, "/category/grains");
  assert.equal(shelfPath("a b", { type: "c&d" }), "/category/a%20b?type=c%26d");
});

test("without the product types the main categories still work", () => {
  assert.deepEqual(categoryMenu(categories, null).map(({ name, path, items }) => [name, path, items.length]),
    [["Fresh Fruits", "/category/fresh-fruits", 0], ["Grains & Legumes", "/category/grains", 0], ["Gift hampers", "/category/gift-hampers", 0]]);
});

test("the menu opens at the page's own category", () => {
  const at = (slug: string | null, subcategory: string | null = null, code: string | null = null) => {
    const found = menuCategoryAt(menu, { slug, subcategory, type: code });
    return found && [found.category.name, found.exact];
  };
  assert.deepEqual(at("grains", "beans"), ["Beans", true]);
  assert.deepEqual(at("grains", null, "rice"), ["Rice & Grains", true]);
  assert.deepEqual(at("fresh-fruits"), ["Fresh Fruits", true]);
  assert.deepEqual(at("grains"), ["Rice & Grains", false], "a page for several: opens at the first, which isn't the page itself");
  assert.deepEqual(at("grains", "unknown"), ["Rice & Grains", false]);
  assert.deepEqual([at(null), at("unknown")], [null, null]);
});

test("the address says what is listed, and another category starts afresh", () => {
  const params = new URLSearchParams("category=grains&type=rice&sort=name&page=3");
  assert.deepEqual([catalogQuery(params).type, catalogQuery(params).subcategory], ["rice", undefined]);
  assert.equal(changeCatalogFilter(params, "category", "fresh-fruits").toString(), "category=fresh-fruits&sort=name");
  assert.equal(changeCatalogFilter(params, "type", "").toString(), "category=grains&sort=name");
});
