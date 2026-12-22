/**
 * One checkout for several sellers (since 2026-12-22): the wording the customer and the rider read, and the amount
 * paid at the door for a trip (several sellers' parts brought together by one rider).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliveryLabel, problemText, sellerList, tripStepLabel } from '../src/utils/oneCheckout.ts';
import { dueAtDoor, tripDue } from '../src/utils/doorPayment.ts';

test('sellers are listed the way people say them', () => {
  assert.equal(sellerList([]), '');
  assert.equal(sellerList(['GreenFarm']), 'GreenFarm');
  assert.equal(sellerList(['GreenFarm', 'Lake Farm']), 'GreenFarm and Lake Farm');
  assert.equal(sellerList(['A', 'B', 'C']), 'A, B and C');
});

test('each delivery says how it comes before the order is placed', () => {
  assert.equal(deliveryLabel({ kind: 'now', together: true, sellers: ['GreenFarm', 'Accra Fresh'] }, 1),
    'One rider collects from GreenFarm and Accra Fresh and brings everything together: one delivery code, one payment.');
  assert.match(deliveryLabel({ kind: 'now', together: false, sellers: ['Lake Farm'] }, 2), /separate delivery/);
  assert.equal(deliveryLabel({ kind: 'now', together: false, sellers: ['Lake Farm'] }, 1), "Lake Farm's items are delivered to your door.");
  assert.match(deliveryLabel({ kind: 'preorder', together: false, sellers: ['GreenFarm'] }, 1), /pre-order comes in its own delivery, when the goods arrive/);
});

test('basket problems are explained in plain words', () => {
  assert.equal(problemText({ reason: 'unavailable', name: 'Okra', available: 0 }), 'Okra is no longer available.');
  assert.equal(problemText({ reason: 'insufficient_stock', name: 'Yam', available: 2 }), 'Only 2 of Yam left.');
  assert.equal(problemText({ reason: 'insufficient_stock', name: 'Yam', available: 0 }), 'Yam is out of stock.');
  assert.equal(problemText({ reason: 'customer_limit', name: 'Rice', available: 1 }), 'You can pre-order 1 more of Rice.');
});

test('a trip is paid once: what is still due for every part, else the order total', () => {
  const trip = { due: 145.5, parts: [{}, {}] };
  assert.equal(tripDue(100, trip), 145.5);
  assert.equal(tripDue(100, { due: 145.5, parts: [{}] }), 100, 'a trip of one part is just the order');
  assert.equal(tripDue(100, { due: 0, parts: [{}, {}] }), 100);
  assert.equal(tripDue(100, null), 100);
  assert.equal(dueAtDoor({ total: 40, tripSummary: trip }), 145.5);
  assert.equal(dueAtDoor({ total: 40, tripSummary: undefined }), 40);
});

test("the rider's card names the part of the trip", () => {
  assert.equal(tripStepLabel(0, 2), 'Part 1 of 2: collect from each seller, then deliver them together');
});
