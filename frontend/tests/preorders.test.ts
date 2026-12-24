/**
 * Tests for pre-orders in the storefront, the product form and the seller screens: the expected date in words, what a
 * product card says, the form's checks and the fields it sends, stock lists leaving pre-orders out, and the seller's
 * order steps. Module: frontend tests (Node's test runner, pure helpers only).
 */
import assert from "node:assert/strict";
import test from "node:test";
import { blankOption, checkOptions, draftOf, optionInputs, waitingFor, type OptionDraft, type PreorderDraft } from "../src/utils/optionForm.ts";
import { addDays, cardState, checkoutPath, expectedText, preorderClosedText, preorderLimit, shortExpected, today } from "../src/utils/preorders.ts";
import { optionStatus, productStockState, stockFilter } from "../src/pages/admin/lib/stock.ts";
import { progressSteps, sellerActions } from "../src/pages/seller/lib/orders.ts";
import type { PreorderInfo, ProductVariant } from "../src/types/index.ts";

const units = [{ code: "bag", name: "Bag", abbreviation: "bag", category: "package" }];
const inDays = (days: number) => addDays(today(), days);
const iso = (day: string, end = false) => `${day}T${end ? "23:59:59.999" : "00:00:00.000"}Z`;
const info = (fields: Partial<PreorderInfo> = {}): PreorderInfo => ({ state: "open", expectedFrom: "2027-01-12T00:00:00.000Z", closesAt: "2027-01-10T23:59:59.999Z", perCustomer: 2, ...fields });

test("the expected date always reads as an estimate", () => {
  assert.equal(expectedText(info()), "around 12 January 2027");
  assert.equal(expectedText(info({ expectedTo: "2027-01-20T00:00:00.000Z" })), "between 12 January and 20 January 2027");
  assert.equal(expectedText({ expectedFrom: "2026-12-28T00:00:00.000Z", expectedTo: "2027-01-04T00:00:00.000Z" }), "between 28 December 2026 and 4 January 2027");
  assert.equal(shortExpected(info()), "around 12 Jan");
});

test("a card offers a pre-order only when nothing is in stock and it is open", () => {
  assert.deepEqual(cardState({ stock: 3, optionCount: 1 }), { available: true, muted: false, badge: null, link: null, blocked: "Out of stock" });
  const open = cardState({ stock: 0, preorder: info(), optionCount: 1 });
  assert.deepEqual([open.badge, open.link, open.muted], ["Order", "Order", false]);
  assert.doesNotMatch(JSON.stringify(open), /Jan|2027|[Ee]xpected/, "the card names no date; the product's page does");
  const full = cardState({ stock: 0, preorder: info({ state: "full" }), optionCount: 1 });
  assert.deepEqual([full.badge, full.link, full.muted], ["Fully pre-ordered", null, true]);
  assert.equal(cardState({ stock: 0, optionCount: 1 }).badge, "Out of stock");
  assert.equal(preorderClosedText(info({ state: "upcoming", opensAt: "2026-12-30T00:00:00.000Z" })), "Pre-orders open 30 Dec");
});

test("a customer can take up to the seller's limit, or what is left", () => {
  assert.equal(preorderLimit(info()), 2);
  assert.equal(preorderLimit(info({ placesLeft: 1 })), 1);
  assert.equal(preorderLimit(info({ state: "closed" })), 0);
  assert.equal(checkoutPath("ama-farm"), "/checkout/ama-farm");
  assert.equal(checkoutPath("ama-farm", "preorder"), "/checkout/ama-farm?mode=preorder");
});

const typed = (fields: Partial<PreorderDraft> = {}): PreorderDraft => ({ expectedFrom: inDays(20), expectedTo: "", opensAt: "", closesAt: inDays(15), limit: "50", perCustomer: "2", price: "", note: "", paused: false, ...fields });
const draft = (fields: Partial<OptionDraft> = {}): OptionDraft => ({ ...blankOption("new-1"), sellingUnit: "bag", price: "60", availability: "pre-order", preorder: typed(), ...fields });
const errorsOf = (entry: OptionDraft) => checkOptions([entry], units).errors[entry.key] ?? {};

test("the form checks a pre-order like the server", () => {
  assert.deepEqual(errorsOf(draft()), {});
  assert.ok(errorsOf(draft({ stock: "4" })).stock, "stock must be sold first");
  assert.deepEqual(Object.keys(errorsOf(draft({ preorder: typed({ expectedFrom: "", closesAt: "", limit: "", perCustomer: "" }) }))).sort(), ["closesAt", "expectedFrom", "limit", "perCustomer"]);
  assert.ok(errorsOf(draft({ preorder: typed({ expectedFrom: today() }) })).expectedFrom, "today isn't the future");
  assert.ok(errorsOf(draft({ preorder: typed({ expectedFrom: inDays(181) }) })).expectedFrom, "too far ahead");
  assert.ok(errorsOf(draft({ preorder: typed({ expectedTo: inDays(19) }) })).expectedTo);
  assert.ok(errorsOf(draft({ preorder: typed({ closesAt: inDays(21) }) })).closesAt, "closes after the goods are expected");
  assert.ok(errorsOf(draft({ preorder: typed({ opensAt: inDays(16) }) })).opensAt);
  assert.ok(errorsOf(draft({ preorder: typed({ perCustomer: "21" }) })).perCustomer, "above the basket's limit");
  assert.ok(errorsOf(draft({ preorder: typed({ limit: "3", perCustomer: "4" }) })).perCustomer);
  assert.ok(errorsOf(draft({ preorder: typed({ price: "0" }) })).preorderPrice);
  assert.deepEqual(errorsOf(draft({ availability: "in-stock", preorder: typed({ expectedFrom: "" }) })), {}, "hidden fields never block saving");
});

const saved = (fields: Partial<ProductVariant> = {}, preorder: Partial<PreorderInfo> = {}): ProductVariant => ({
  _id: "v1", label: "Bag", sellingUnit: "bag", price: 60, stock: 0, isActive: true, availability: "pre-order",
  // Late already: saved dates in the past must not stop an edit of something else.
  preorder: { ...info(), expectedFrom: iso(inDays(-2)), closesAt: iso(inDays(-5), true), limit: 50, perCustomer: 2, reserved: 8, allocated: 3, held: 0, ...preorder }, ...fields,
});

test("only what changed in a pre-order is sent", () => {
  const entry = draftOf(saved(), units);
  assert.deepEqual([entry.preorder.expectedFrom, entry.preorder.closesAt, entry.preorder.limit], [inDays(-2), inDays(-5), "50"]);
  assert.deepEqual(optionInputs([entry], units), []);
  assert.deepEqual(errorsOf(entry), {}, "a late pre-order can still be edited");
  const change = (fields: Partial<PreorderDraft>) => optionInputs([{ ...entry, preorder: { ...entry.preorder, ...fields } }], units);
  assert.deepEqual(change({ paused: true, note: " Soon " }), [{ _id: "v1", preorder: { note: "Soon", paused: true } }]);
  assert.deepEqual(change({ price: "55.5" }), [{ _id: "v1", preorder: { price: 55.5 } }]);
  assert.ok(errorsOf({ ...entry, preorder: { ...entry.preorder, limit: "7" } }).limit, "8 are already pre-ordered");
  assert.deepEqual(optionInputs([{ ...entry, availability: "unavailable" }], units), [{ _id: "v1", availability: "unavailable" }]);
  assert.equal(waitingFor(saved()), 5);
});

test("starting a pre-order sends all its fields, and a new one never inherits old dates", () => {
  const ended = draftOf(saved({ availability: "in-stock" }), units);
  assert.deepEqual([ended.preorder.expectedFrom, ended.preorder.closesAt, ended.preorder.limit], ["", "", "50"]);
  assert.equal(waitingFor(ended.saved), 0);
  assert.deepEqual(optionInputs([{ ...ended, availability: "pre-order", preorder: typed() }], units), [{
    _id: "v1", availability: "pre-order",
    preorder: { expectedFrom: inDays(20), expectedTo: null, opensAt: null, closesAt: inDays(15), limit: 50, perCustomer: 2, price: null, note: null, paused: false },
  }]);
  const [fresh] = optionInputs([draft()], units);
  assert.deepEqual([fresh!.availability, fresh!.stock, fresh!.preorder!.limit], ["pre-order", 0, 50]);
  assert.equal(optionInputs([draft({ availability: "in-stock" })], units)[0]!.preorder, undefined, "kept while typing, not sent");
});

test("options on pre-order are never low or out of stock", () => {
  const waiting = saved(), empty = saved({ _id: "v2", availability: "in-stock" });
  const product = (...variants: ProductVariant[]) => ({ _id: "p", unit: "Bag", price: 60, stock: 0, variants });
  assert.equal(optionStatus(waiting, 10), "pre-order");
  assert.deepEqual(["restock", "out", "in", ""].map((view) => stockFilter(view, 10)(waiting)), [false, false, false, true]);
  assert.equal(stockFilter("out", 10)(empty), true);
  assert.equal(productStockState(product(waiting), 10), "in");
  assert.equal(productStockState(product(waiting, empty), 10), "out");
  assert.equal(productStockState(product(waiting, { ...empty, stock: 4 }), 10), "low");
});

test("a seller can only cancel an order that is waiting; its steps start with the pre-order", () => {
  assert.deepEqual(sellerActions("Pre-ordered"), ["Cancelled"]);
  const steps = (status: string, reached: string[]) => progressSteps(status, "delivery", reached).map(({ label, state }) => `${label}:${state}`);
  assert.deepEqual(steps("Pre-ordered", ["Pre-ordered"]).slice(0, 2), ["Pre-ordered:current", "Confirmed:upcoming"]);
  assert.deepEqual(steps("Confirmed", ["Pre-ordered", "Confirmed"]).slice(0, 2), ["Pre-ordered:done", "Confirmed:current"]);
  assert.deepEqual(steps("Cancelled", ["Pre-ordered", "Cancelled"]), ["Pre-ordered:done", "Cancelled:current"]);
  assert.deepEqual(steps("Order Placed", ["Order Placed"])[0], "Placed:current");
});
