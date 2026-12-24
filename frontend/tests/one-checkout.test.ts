/**
 * The checkout page (since 2026-12-22): what the customer and the rider read, delivery by delivery, and the amount
 * paid at the door for a trip (several sellers' parts brought together by one rider).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { OnePart, SellerQuote } from '../src/frontApisRoute/checkout.ts';
import { deliveryPlan, problemText, productsIn, sellerList, summaryTotals, tripStepLabel, undeliverable, wholeQuote } from '../src/utils/oneCheckout.ts';
import { dueAtDoor, tripDue } from '../src/utils/doorPayment.ts';

test('sellers are listed the way people say them', () => {
  assert.equal(sellerList([]), '');
  assert.equal(sellerList(['GreenFarm']), 'GreenFarm');
  assert.equal(sellerList(['GreenFarm', 'Lake Farm']), 'GreenFarm and Lake Farm');
  assert.equal(sellerList(['A', 'B', 'C']), 'A, B and C');
});

const line = (name: string, lineTotal: number, note?: string) => ({ product: name, name, image: '', unit: '1kg', price: lineTotal, originalPrice: 0, quantity: 1, stock: 9, lineTotal,
  ...(note && { preorder: { expectedFrom: '2027-01-12T00:00:00.000Z', note } }) });
const part = (seller: string, delivery: number, subtotal: number, deliveryFee: number, over: Partial<OnePart> = {}): OnePart =>
  ({ seller: { name: seller, slug: seller, logo: '' }, kind: 'now', delivery, items: [line(`${seller} item`, subtotal)], subtotal, deliveryFee, tax: 0, total: subtotal + deliveryFee, ...over });

test('each delivery lists its items and what is paid when it arrives, without naming a seller', () => {
  const parts = [part('Yam House', 0, 100, 15), part('Accra Fresh', 0, 20.1, 5), part('Lake Farm', 1, 40, 15, { tax: 4, total: 59 }),
    part('Yam House', 2, 50, 15, { kind: 'preorder', items: [line('Rice', 50, 'New harvest')], expected: { expectedFrom: '2027-01-12T00:00:00.000Z' } })];
  const plan = deliveryPlan({ parts, deliveries: [{ kind: 'now', together: true, sellers: ['Yam House', 'Accra Fresh'], fee: 20 }, { kind: 'now', together: false, sellers: ['Lake Farm'], fee: 15 }, { kind: 'preorder', together: false, sellers: ['Yam House'], fee: 15 }] });
  assert.deepEqual(plan.map(({ title, due, fee, tax, items }) => [title, due, fee, tax, items.length]), [['Delivery 1', 140.1, 20, 0, 2], ['Delivery 2', 59, 15, 4, 1], ['Pre-order', 65, 15, 0, 1]]);
  assert.equal(plan[2]!.how, 'Expected around 12 January 2027, in its own delivery.');
  assert.deepEqual(plan[2]!.notes, ['Rice: New harvest']);
  assert.doesNotMatch(plan.map(({ title, how }) => title + how).join(), /Yam House|Accra Fresh|Lake Farm/);
  assert.equal(plan.reduce((sum, { due }) => sum + due, 0), parts.reduce((sum, { total }) => sum + total, 0), 'the deliveries add up to the total');
});

test('one delivery of goods in stock is not numbered', () => {
  assert.deepEqual(deliveryPlan({ parts: [part('Yam House', 0, 10, 0)], deliveries: [{ kind: 'now', together: false, sellers: ['Yam House'], fee: 0 }] }).map(({ title }) => title), ['In stock now']);
});

test('products are counted as the server counts delivery fees: two sizes of one product are one', () => {
  const small = line('Yam', 10), large = { ...line('Yam', 25), variant: 'large' };
  assert.equal(productsIn({ parts: [part('Yam House', 0, 35, 15, { items: [small, large] }), part('Lake Farm', 1, 40, 15)] }), 2);
  const later = part('Yam House', 1, 25, 15, { kind: 'preorder', items: [large] });
  assert.equal(productsIn({ parts: [part('Yam House', 0, 10, 15, { items: [small] }), later] }), 2, 'bought now and pre-ordered: it comes twice');
});

test('goods in stock and pre-orders are added up exactly', () => {
  assert.deepEqual(summaryTotals({ now: { subtotal: 0.1, deliveryFee: 15, tax: 0.01, total: 15.11 }, preorder: { subtotal: 0.2, deliveryFee: 5, tax: 0.02, total: 5.22 } }), { subtotal: 0.3, deliveryFee: 20, tax: 0.03 });
  assert.deepEqual(summaryTotals({ now: null, preorder: null }), { subtotal: 0, deliveryFee: 0, tax: 0 });
});

test("one seller's prices read like the whole cart's, with the products that can't be delivered", () => {
  const quote: SellerQuote = { seller: { name: 'Lake Farm', slug: 'lake-farm', logo: '' }, items: [line('Avocado', 40)], problems: [], subtotal: 40, deliveryFee: 15, tax: 4, total: 59, currency: 'GHS', paymentMethod: 'cash', delivery: { available: false, region: 'Volta' } };
  const whole = wholeQuote(quote, 'now');
  assert.deepEqual([whole.total, whole.now?.total, whole.preorder, whole.terms, deliveryPlan(whole)[0]!.due], [59, 59, null, null, 59]);
  assert.deepEqual(undeliverable(whole), ['Avocado']);
  assert.deepEqual(undeliverable(wholeQuote({ ...quote, delivery: { available: true, region: 'Volta' } }, 'now')), []);
  assert.deepEqual(undeliverable(wholeQuote({ ...quote, delivery: null }, 'now')), [], 'no address chosen yet');
  const later = wholeQuote({ ...quote, preorder: { expectedFrom: '2027-01-12T00:00:00.000Z', terms: 'key' } }, 'preorder');
  assert.deepEqual([later.now, later.preorder?.total, later.terms, deliveryPlan(later)[0]!.title], [null, 59, 'key', 'Pre-order']);
  assert.deepEqual(wholeQuote({ ...quote, items: [] }, 'now').parts, [], 'nothing left to buy');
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
