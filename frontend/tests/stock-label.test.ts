import assert from "node:assert/strict";
import test from "node:test";
import { stockLabel } from "../src/utils/stockLabel.ts";
import { HOME_DEFAULTS, homeSettings } from "../src/utils/homeSections.ts";
import { maxQuantity } from "../src/utils/orderLimits.ts";

test("cards say the real count, a low count, or why there is none", () => {
  assert.deepEqual(stockLabel(18, 5), { state: "in", text: "18 in stock" });
  assert.deepEqual(stockLabel(6, 5), { state: "in", text: "6 in stock" });
  assert.deepEqual(stockLabel(5, 5), { state: "low", text: "Only 5 left" }, "at the level counts as low");
  assert.deepEqual(stockLabel(1, 5), { state: "low", text: "Only 1 left" });
  assert.deepEqual(stockLabel(0, 5), { state: "out", text: "Out of stock" });
  assert.deepEqual(stockLabel(3, 2), { state: "in", text: "3 in stock" }, "the admin's level, not a fixed five");
});

test("a pre-order is never shown as stock", () => {
  assert.deepEqual(stockLabel(0, 5, { state: "open" }), { state: "preorder", text: "Available for pre-order" });
  assert.deepEqual(stockLabel(0, 5, { state: "full" }), { state: "closed", text: "Fully pre-ordered" });
  assert.deepEqual(stockLabel(0, 5, { state: "closed" }), { state: "closed", text: "Pre-orders closed" });
  assert.equal(stockLabel(4, 5, { state: "open" }).text, "Only 4 left", "stock on hand comes first");
});

test("homepage settings fall back to the defaults", () => {
  assert.deepEqual(homeSettings(undefined), HOME_DEFAULTS);
  assert.equal(homeSettings({ lowStockAt: 3 }).lowStockAt, 3);
  assert.equal(homeSettings({ lowStockAt: 3 }).perSection, 12);
});

test("every seller's stock limits the quantity, up to the per-order limit", () => {
  const seller = { name: "Accra Fresh", slug: "accra-fresh" };
  assert.equal(maxQuantity({ stock: 3, seller }), 3);
  assert.equal(maxQuantity({ stock: 50, seller }), 20);
  assert.equal(maxQuantity({ stock: 0, seller }), 0);
});
