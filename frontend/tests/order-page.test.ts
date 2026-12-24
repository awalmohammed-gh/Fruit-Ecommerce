/**
 * The rules of the admin Orders page (src/pages/admin/lib/orderPage.ts): filters from the address, the six cards, what
 * the Delivery column says, who can take a step, and the page numbers.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { canGetRider, canTake, deliveryText, filtersFrom, GREENFARM_VENDOR_ID, inPieces, orderCards, pagesShown } from "../src/pages/admin/lib/orderPage.ts";

const from = (query: string) => filtersFrom(new URLSearchParams(query), 20);

test("the address sets the filters, and values nobody offers are ignored", () => {
  assert.deepEqual(from("stage=out&q=ama&payment=paid&delivery=own-rider&days=30&page=3&rows=50"),
    { stage: "out", q: "ama", payment: "paid", delivery: "own-rider", days: "30", vendor: "", page: 3, limit: 50 });
  assert.deepEqual(from("stage=lost&payment=maybe&delivery=x&days=12&vendor=abc&page=-2&rows=7"),
    { stage: "", q: "", payment: "", delivery: "", days: "", vendor: "", page: 1, limit: 20 });
});

test("the sidebar's badge link still opens GreenFarm's own waiting orders", () => {
  const filters = from("store=greenfarm&stage=pending");
  assert.equal(filters.vendor, GREENFARM_VENDOR_ID);
  assert.equal(filters.stage, "pending");
  assert.equal(from("stage=unconfirmed").stage, "unconfirmed");
});

const flat = Array.from({ length: 14 }, () => 0);
const overview = (all: number[]) => ({
  byStatus: { "Pre-ordered": 1, "Order Placed": 2, Confirmed: 3, Packed: 4, Assigned: 1, "Out for Delivery": 2, Delivered: 6, Cancelled: 1 },
  lines: { all, preorders: flat, pending: flat, processing: flat, out: flat, unconfirmed: flat, completed: flat, cancelled: flat },
  unconfirmed: { count: 2, oldest: null, cancelledAfterHours: 24 }, sellers: [],
});

test("the cards add up to every order, and only pre-orders are left out of the five stages", () => {
  const cards = orderCards(overview(flat));
  assert.deepEqual(cards.map((card) => card.value), [20, 5, 5, 2, 6, 1]);
  assert.equal(cards.slice(1).reduce((sum, card) => sum + card.value, 0) + 1, cards[0]!.value);
  assert.equal(cards[1]!.note, "2 to confirm, 3 to pack");
  assert.equal(cards[4]!.note, "30% of all orders");
});

test("the change compares this week with the week before, and is never made up", () => {
  const weeks = (before: number, now: number) => orderCards(overview([...Array.from({ length: 7 }, () => before), ...Array.from({ length: 7 }, () => now)]))[0]!;
  assert.equal(weeks(2, 3).change, 50);
  assert.equal(weeks(4, 1).change, -75);
  assert.equal(weeks(0, 1).change, null);
  assert.equal(weeks(0, 1).note, "7 new in 7 days");
  assert.equal(weeks(0, 0).note, "none in the last 14 days");
});

type Row = Parameters<typeof deliveryText>[0];
const row = (values: object) => ({ fulfilment: "delivery", statusHistory: [], ...values }) as unknown as Row;
const says = (values: object) => { const { title, detail } = deliveryText(row(values), (day) => `on ${day}`); return [title, detail]; };

test("the Delivery column says where the order is and who has it", () => {
  const rider = { fullName: "Kofi" };
  assert.deepEqual(says({ status: "Order Placed" }), ["Not assigned", "Confirm it first"]);
  assert.deepEqual(says({ status: "Confirmed" }), ["Preparing", ""]);
  assert.deepEqual(says({ status: "Packed" }), ["Needs a rider", ""]);
  assert.deepEqual(says({ status: "Packed", deliveryStatus: "Failed Delivery" }), ["Delivery failed", "Needs another rider"]);
  assert.deepEqual(says({ status: "Assigned", deliveryPartner: rider }), ["Assigned", "Kofi"]);
  assert.deepEqual(says({ status: "Out for Delivery", deliveryPartner: rider }), ["With rider", "Kofi"]);
  assert.deepEqual(says({ status: "Delivered", deliveryPartner: rider, statusHistory: [{ status: "Delivered", timestamp: "Monday" }] }), ["Delivered", "on Monday"]);
  assert.deepEqual(says({ status: "Cancelled", deliveryPartner: rider }), ["", ""]);
});

test("an order the customer's own rider collects is never offered to a GreenFarm rider", () => {
  assert.deepEqual(says({ status: "Packed", fulfilment: "pickup", pickup: { riderName: "Yaw" } }), ["Customer's rider", "Yaw"]);
  assert.equal(canGetRider({ status: "Packed", fulfilment: "pickup" }), false);
  assert.equal(canGetRider({ status: "Packed", fulfilment: "delivery" }), true);
  assert.equal(canGetRider({ status: "Order Placed", fulfilment: "delivery" }), false);
});

test("a step is offered only when the server lists it, and never the status the order already has", () => {
  assert.equal(canTake({ status: "Order Placed", statusOptions: ["Order Placed", "Confirmed", "Cancelled"] }, "Confirmed"), true);
  assert.equal(canTake({ status: "Confirmed", statusOptions: ["Confirmed", "Packed"] }, "Confirmed"), false);
  assert.equal(canTake({ status: "Delivered" }, "Cancelled"), false);
});

test("long selections go in pieces, and long lists show few page numbers", () => {
  assert.deepEqual(inPieces([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(pagesShown(1, 3), [1, 2, 3]);
  assert.deepEqual(pagesShown(6, 12), [1, null, 5, 6, 7, null, 12]);
  // A gap of a single page shows that page.
  assert.deepEqual(pagesShown(4, 12), [1, 2, 3, 4, 5, null, 12]);
});
