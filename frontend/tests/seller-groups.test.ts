/**
 * Tests for the Phase 11 seller grouping helpers (src/utils/sellerGroups.ts) and the quantity limits that know about
 * independent sellers' masked stock (src/utils/orderLimits.ts). Pure functions, no browser.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkoutNumber, checkoutStartPath, groupCartItems, groupOrders, isGreenFarmOrder, receiptSummary, sellerName } from "../src/utils/sellerGroups.ts";
import { MAX_PER_PRODUCT, exactStock, maxQuantity } from "../src/utils/orderLimits.ts";

const lake = { name: "Lake Farm", slug: "lake-farm" };
const greenFarm = { name: "GreenFarm", slug: "greenfarm" };
const line = (id: string, seller?: { name: string; slug: string }) => ({ product: { _id: id, ...(seller && { seller }) }, quantity: 1 });

test("cart lines follow the server's seller groups and totals", () => {
  const items = [line("a", greenFarm), line("b", lake), line("c", greenFarm)];
  const groups = groupCartItems(items, [
    { seller: lake, productIds: ["b"], subtotal: 10, deliveryFee: 23, tax: 1, total: 34 },
    { seller: greenFarm, productIds: ["a", "c"], subtotal: 300, deliveryFee: 0, tax: 30, total: 330 },
  ]);
  assert.deepEqual(groups.map((group) => [group.seller.slug, group.items.map((item) => item.product._id), group.totals?.total]),
    [["lake-farm", ["b"], 34], ["greenfarm", ["a", "c"], 330]]);
});

test("lines the server's groups don't cover still show, under their seller, without totals", () => {
  const groups = groupCartItems([line("a", greenFarm), line("b", lake), line("d", lake), line("e")], [
    { seller: greenFarm, productIds: ["a", "gone"], subtotal: 1, deliveryFee: 23, tax: 0.1, total: 24.1 },
  ]);
  assert.deepEqual(groups.map((group) => [group.seller.slug, group.items.map((item) => item.product._id), group.totals]),
    [["greenfarm", ["a"], { subtotal: 1, deliveryFee: 23, tax: 0.1, total: 24.1 }], ["lake-farm", ["b", "d"], null], ["greenfarm", ["e"], null]]);
  assert.deepEqual(groupCartItems([]), []);
});

test("orders group under their checkout; older orders stand alone", () => {
  const orders = [
    { _id: "1", parentOrderId: "p2" }, { _id: "2" }, { _id: "3", parentOrderId: "p2" }, { _id: "4", parentOrderId: "p1" }, { _id: "5", parentOrderId: null },
  ];
  assert.deepEqual(groupOrders(orders).map((group) => [group.checkoutId, group.orders.map((order) => order._id)]),
    [["p2", ["1", "3"]], [null, ["2"]], ["p1", ["4"]], [null, ["5"]]]);
});

test("seller labels and checkout numbers", () => {
  assert.equal(sellerName({}), "GreenFarm");
  assert.equal(sellerName({ vendorSnapshot: lake }), "Lake Farm");
  assert.equal(isGreenFarmOrder({}), true);
  assert.equal(isGreenFarmOrder({ vendorSnapshot: greenFarm }), true);
  assert.equal(isGreenFarmOrder({ vendorSnapshot: lake }), false);
  assert.equal(checkoutNumber("6650c1f2a9d3e4b5c6d7e8f9"), "C6D7E8F9");
});

test("quantity limits use the cart's real figure, and don't trust an independent seller's masked stock", () => {
  assert.equal(exactStock({ seller: greenFarm }), true);
  assert.equal(exactStock({}), true);
  assert.equal(exactStock({ seller: lake }), false);
  assert.equal(maxQuantity({ stock: 7, seller: greenFarm }), 7);
  assert.equal(maxQuantity({ stock: 70 }), MAX_PER_PRODUCT);
  assert.equal(maxQuantity({ stock: 1, seller: lake }), MAX_PER_PRODUCT, "1 only means in stock");
  assert.equal(maxQuantity({ stock: 0, seller: lake }), 0);
  assert.equal(maxQuantity({ stock: 1, seller: lake }, { maxQuantity: 4 }), 4, "the cart line's real figure wins");
  assert.equal(maxQuantity({ stock: 9, seller: greenFarm }, { maxQuantity: 0 }), 0);
  assert.equal(maxQuantity({ stock: 9, seller: greenFarm }, null), 9);
});

test("/checkout without a seller goes to the only seller, an older link's seller, or the basket", () => {
  assert.equal(checkoutStartPath([{ seller: lake }], null), "/checkout/lake-farm");
  assert.equal(checkoutStartPath([{ seller: lake }, { seller: greenFarm }], null), "/cart", "several sellers choose in the basket");
  assert.equal(checkoutStartPath([], null), "/cart");
  assert.equal(checkoutStartPath([{ seller: lake }, { seller: greenFarm }], "greenfarm"), "/checkout/greenfarm");
  assert.equal(checkoutStartPath([], "a b"), "/checkout/a%20b");
});

test("a receipt's overall status reads as a label and its progress (Phase 12)", () => {
  const progress = (delivered: number, cancelled: number, total = 2) => ({ total, delivered, cancelled, open: total - delivered - cancelled });
  assert.deepEqual(receiptSummary({ status: "in_progress", progress: progress(1, 0) }),
    { label: "In progress", className: "bg-indigo-100 text-indigo-700", progress: "1 of 2 delivered" });
  assert.equal(receiptSummary({ status: "partly_completed", progress: progress(1, 1) }).progress, "1 of 2 delivered · 1 cancelled");
  assert.equal(receiptSummary({ status: "partly_completed", progress: progress(1, 1) }).label, "Partly completed");
  assert.equal(receiptSummary({ status: "completed", progress: progress(2, 0) }).label, "Completed");
  assert.equal(receiptSummary({ status: "cancelled", progress: progress(0, 2) }).progress, "0 of 2 delivered · 2 cancelled");
});
