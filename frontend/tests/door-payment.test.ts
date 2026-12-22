/** Payment at the door: the words customers, riders and staff see, the transaction ID and the cash count checks. */
import assert from "node:assert/strict";
import test from "node:test";
import { awaitingPayment, cleanReference, guessNetwork, handInProblem, isReference, momoPhone, networkName, paidOnline, payIn, paymentText, riderAtDoor } from "../src/utils/doorPayment.ts";

test("says how an order was paid, and nothing invented for older orders", () => {
  assert.equal(paymentText({ isPaid: false }), "Pay on delivery");
  assert.equal(paymentText({ isPaid: true, payment: { method: "cash" } }), "Paid in cash");
  assert.equal(paymentText({ isPaid: true, payment: { method: "mobile-money" } }), "Paid by mobile money");
  assert.equal(paymentText({ isPaid: true, payment: { method: "mobile-money", state: "checking" } }), "Mobile money, being checked");
  assert.equal(paymentText({ isPaid: true, payment: { method: "mobile-money", state: "confirmed" } }), "Paid by mobile money");
  assert.equal(paymentText({ isPaid: true }), "Paid");
  assert.equal(paymentText({ isPaid: true, payment: null }), "Paid");
});

test("knows when Paystack confirmed the money, and when the rider is waiting for it", () => {
  assert.equal(paidOnline({ isPaid: true, payment: { provider: "paystack" } }), true);
  assert.equal(paidOnline({ isPaid: true, payment: {} }), false, "typed by the rider");
  assert.equal(paidOnline({ isPaid: false, payment: { provider: "paystack" } }), false);
  assert.equal(paidOnline(null), false);
  const order = (arrivedAt: string | null, isPaid = false) => ({ isPaid, arrivedAt });
  assert.equal(awaitingPayment({ status: "On The Way", order: order("2026-12-20T10:00:00Z") }), true);
  assert.equal(awaitingPayment({ status: "On The Way", order: order(null) }), false, "not arrived yet");
  assert.equal(awaitingPayment({ status: "On The Way", order: order("2026-12-20T10:00:00Z", true) }), false, "already paid");
  assert.equal(awaitingPayment({ status: "Delivered", order: order("2026-12-20T10:00:00Z") }), false);
  assert.equal(awaitingPayment({ status: "On The Way", order: null }), false);
});

test("tells the customer to pay only while the rider is at the door with an unpaid delivery", () => {
  const atDoor = { isPaid: false, status: "Out for Delivery", fulfilment: "delivery", riderArrivedAt: "2026-12-21T10:00:00Z" };
  assert.equal(riderAtDoor(atDoor), true);
  assert.equal(riderAtDoor({ ...atDoor, riderArrivedAt: null }), false, "the rider hasn't arrived");
  assert.equal(riderAtDoor({ ...atDoor, riderArrivedAt: undefined }), false, "an order from before this existed");
  assert.equal(riderAtDoor({ ...atDoor, isPaid: true }), false, "already paid");
  assert.equal(riderAtDoor({ ...atDoor, status: "Delivered" }), false);
  assert.equal(riderAtDoor({ ...atDoor, fulfilment: "pickup" }), false, "the customer's own rider pays at the counter");
});

test("offers mobile money only when GreenFarm takes it", () => {
  assert.equal(payIn(false), "in cash");
  assert.equal(payIn(true), "in cash or by mobile money");
});

test("cleans a transaction ID and refuses what can't be one", () => {
  assert.equal(cleanReference(" 4521 8890 ab "), "45218890AB");
  for (const good of ["45218890123", "PP241220.1534.A12345", " 0000 1234 "]) assert.ok(isReference(good), good);
  for (const bad of ["", "12345", "ABCDEFGH", "1234 $567", "1".repeat(41)]) assert.ok(!isReference(bad), bad);
});

test("a hand-in needs an amount, and a reason only when the cash differs", () => {
  assert.equal(handInProblem("", 100, ""), "Enter the cash you counted");
  for (const bad of ["abc", "-5", "1.234"]) assert.match(handInProblem(bad, 100, ""), /amount in cedis/, bad);
  assert.equal(handInProblem("100", 100, ""), "");
  assert.equal(handInProblem("0.3", 0.1 + 0.2, ""), "");
  assert.match(handInProblem("90", 100, " "), /short/);
  assert.match(handInProblem("110", 100, ""), /over/);
  assert.equal(handInProblem("90", 100, "Gave wrong change"), "");
});

test("the rider's mobile money form: Ghana numbers in any usual form, and the network they most likely belong to", () => {
  assert.equal(momoPhone("024 123 4567"), "0241234567");
  assert.equal(momoPhone("+233 24 123 4567"), "0241234567");
  assert.equal(momoPhone("233-50-123-4567"), "0501234567");
  for (const wrong of ["", "12345", "0311234567", "02412345678", "+44 20 1234 5678"]) assert.equal(momoPhone(wrong), "", wrong);
  assert.deepEqual(["0241234567", "0551234987", "0201234567", "0501234567", "0271234567", "0571234567", "0291234567", ""].map(guessNetwork),
    ["mtn", "mtn", "vod", "vod", "atl", "atl", null, null]);
  assert.deepEqual(["mtn", "vod", "atl", "", "orange"].map(networkName), ["MTN", "Telecel", "AirtelTigo", "", ""]);
});
