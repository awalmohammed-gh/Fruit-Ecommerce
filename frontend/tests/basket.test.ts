/**
 * The basket page's rules (components/cart/cartShared.ts): the words under each product and what the offers save. The
 * basket is one list for every seller; that each seller still gets its own order is tested on the server
 * (backend/tests/one-checkout.test.ts). Pure functions, no browser.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { lineStatus, savingsOf } from "../src/components/cart/cartShared.ts";
import type { Product } from "../src/types/index.ts";

const product = (over: Partial<Product> = {}) => ({ name: "Yam", price: 80, originalPrice: 100, stock: 40, ...over }) as Product;
const preorder = { state: "open", expectedFrom: "2027-01-12T00:00:00.000Z", closesAt: "2027-01-05T00:00:00.000Z", perCustomer: 5 } as const;

test("a line says whether its product is in stock, and counts only the last few", () => {
  assert.deepEqual(lineStatus({ product: product(), maxQuantity: 10 }, 5), { state: "in", text: "In stock" });
  assert.deepEqual(lineStatus({ product: product({ stock: 5 }), maxQuantity: 5 }, 5), { state: "low", text: "Only 5 left" });
  assert.deepEqual(lineStatus({ product: product({ stock: 5 }), maxQuantity: 5 }, 3), { state: "in", text: "In stock" }, "the shop's own low-stock number decides");
});

test("a pre-order says when it is expected, never that it is in or out of stock", () => {
  assert.deepEqual(lineStatus({ product: product({ stock: 0, preorder }), mode: "preorder", maxQuantity: 5 }, 5), { state: "preorder", text: "Pre-order, expected around 12 Jan" });
});

test("a line that can't be bought any more says so, and what to do", () => {
  assert.deepEqual(lineStatus({ product: product({ stock: 0 }), maxQuantity: 0 }, 5), { state: "out", text: "Out of stock. Remove it to check out." });
  assert.equal(lineStatus({ product: product({ stock: 0, preorder }), mode: "preorder", maxQuantity: 0 }, 5).text, "Can't be pre-ordered any more. Remove it to check out.");
});

test("the saving adds up every offer, times the quantity, and never goes below zero", () => {
  assert.equal(savingsOf([]), 0);
  assert.equal(savingsOf([{ product: product(), quantity: 3 }, { product: product({ price: 10, originalPrice: 10 }), quantity: 4 }, { product: product({ price: 12, originalPrice: 0 }), quantity: 1 }]), 60);
});
