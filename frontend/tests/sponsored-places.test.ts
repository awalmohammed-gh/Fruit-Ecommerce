import assert from "node:assert/strict";
import { test } from "node:test";
import { sponsoredStoresFor, sponsoredWhere } from "../src/utils/sponsoredPlaces.ts";

const at = (query: string, category = "", search = false) => sponsoredWhere(new URLSearchParams(query), { category, search });

test("a category page and its parts have a Sponsored row", () => {
  assert.deepEqual(at("", "fruits"), { category: "fruits" });
  assert.deepEqual(at("page=1&type=rice", "grains"), { category: "grains", type: "rice" });
  assert.deepEqual(at("subcategory=rice-grains", "grains"), { category: "grains", subcategory: "rice-grains" });
});

test("a search has one for its own words", () => {
  assert.deepEqual(at("q=%20kale%20", "", true), { q: "kale" });
  assert.equal(at("", "", true), null);
  assert.equal(at("q=%20", "", true), null);
});

test("all products, later pages, and lists the shopper filtered or sorted have none", () => {
  assert.equal(at(""), null);
  for (const query of ["page=2", "sort=price_asc", "minPrice=5", "maxPrice=9", "organic=true", "stock=in", "vendor=lake-farm", "location=Accra", "minRating=4", "onSale=true", "availability=preorder"]) {
    assert.equal(at(query, "fruits"), null, query);
    assert.equal(at(`q=kale&${query}`, "", true), null, query);
  }
  assert.equal(at("q=kale&category=fruits", "", true), null, "a category chosen in a search is a filter");
});

test("the Vendors page has sponsored stores on its first page and on a search's, not on a filtered or sorted list", () => {
  const plain = { q: "", category: "", location: "", minRating: "", sort: "", page: 1 };
  assert.equal(sponsoredStoresFor(plain), "");
  assert.equal(sponsoredStoresFor({ ...plain, q: "hill" }), "hill");
  for (const change of [{ category: "fruits" }, { location: "Accra" }, { minRating: "4" }, { sort: "name" }, { page: 2 }]) assert.equal(sponsoredStoresFor({ ...plain, q: "hill", ...change }), null, JSON.stringify(change));
});
