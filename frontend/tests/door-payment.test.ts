/** Payment at the door: the words customers, riders and staff see, the transaction ID and the cash count checks. */
import assert from "node:assert/strict";
import test from "node:test";
import { awaitingPayment, cleanReference, handInProblem, isPaymentPage, isReference, paidOnline, payIn, paymentText, riderAtDoor } from "../src/utils/doorPayment.ts";

test("says how an order was paid, and nothing invented for older orders", () => {
  assert.equal(paymentText({ isPaid: false }), "Pay on delivery");
  assert.equal(paymentText({ isPaid: true, payment: { method: "cash" } }), "Paid in cash");
  assert.equal(paymentText({ isPaid: true, payment: { method: "mobile-money" } }), "Paid by mobile money");
  assert.equal(paymentText({ isPaid: true, payment: { method: "mobile-money", state: "checking" } }), "Mobile money, being checked");
  assert.equal(paymentText({ isPaid: true, payment: { method: "mobile-money", state: "confirmed" } }), "Paid by mobile money");
  assert.equal(paymentText({ isPaid: true }), "Paid");
  assert.equal(paymentText({ isPaid: true, payment: null }), "Paid");
});

test("knows when the customer paid on their order page, and when the rider is waiting for the money", () => {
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
  assert.equal(isPaymentPage("https://checkout.paystack.com/abc"), true);
  for (const bad of ["http://checkout.paystack.com/abc", "javascript:alert(1)", "not a url", ""]) assert.equal(isPaymentPage(bad), false, bad);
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
