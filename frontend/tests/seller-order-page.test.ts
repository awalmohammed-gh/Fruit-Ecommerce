/** The words and small rules of the seller's order page (src/pages/seller/lib/orderPage.ts). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextStep, payoutWords, reachedAt, sameRate, timelineText } from '../src/pages/seller/lib/orderPage.ts';

const line = (...statuses: string[]) => statuses.map((status, index) => ({ status, at: `2026-12-21T14:${10 + index}:00.000Z` }));
const kofi = { active: true, firstName: 'Kofi', transport: 'motorbike' as const, pickedUpAt: null, deliveredAt: null };

test('each step has the time it was last reached', () => {
  const timeline = line('Order Placed', 'Confirmed', 'Packed', 'Assigned', 'Packed', 'Assigned');
  assert.equal(reachedAt(timeline, 'Order Placed'), '2026-12-21T14:10:00.000Z');
  assert.equal(reachedAt(timeline, 'Packed'), '2026-12-21T14:14:00.000Z', 'the second time counts');
  assert.equal(reachedAt(timeline, 'Out for Delivery'), '2026-12-21T14:15:00.000Z', 'with the rider from the moment one was chosen');
  assert.equal(reachedAt([...timeline, { status: 'Out for Delivery', at: 'later' }], 'Out for Delivery'), 'later');
  assert.equal(reachedAt(timeline, 'Delivered'), null);
});

test('the sentence under the progress says what to do next, and only to members who can do it', () => {
  const step = (status: string, mayUpdate = true, extra = {}) => nextStep({ status, fulfilment: 'delivery', canUpdate: true, rider: null, ...extra }, mayUpdate);
  assert.match(step('Order Placed')!, /then confirm the order/);
  assert.equal(step('Order Placed', false), 'This order is waiting to be confirmed.');
  assert.match(step('Confirmed')!, /mark them ready for pickup/);
  assert.match(step('Packed')!, /GreenFarm is choosing a rider/);
  assert.match(step('Packed', true, { fulfilment: 'pickup' })!, /customer's own rider/);
  assert.match(step('Assigned', false, { rider: kofi })!, /^Kofi is coming/);
  assert.match(step('Out for Delivery', false)!, /^The GreenFarm rider has the goods/, 'a rider without a name');
  for (const status of ['Delivered', 'Cancelled', 'Pre-ordered']) assert.equal(step(status), null);
});

test('the timeline tells a first try from a delivery that has to be done again', () => {
  const timeline = line('Order Placed', 'Confirmed', 'Packed', 'Assigned', 'Packed', 'Assigned', 'Out for Delivery', 'Packed', 'Assigned', 'Out for Delivery', 'Delivered');
  const titles = timeline.map((_, index) => timelineText(timeline, index, 'delivery').title);
  assert.deepEqual(titles, ['Order placed', 'Order confirmed', 'Order packed', 'Rider chosen', 'Waiting for another rider', 'New rider chosen', 'Out for delivery',
    "Delivery didn't go through", 'New rider chosen', 'Out for delivery', 'Order delivered']);
  assert.equal(timelineText(line('Delivered'), 0, 'pickup').title, 'Order collected');
});

test('the payout status names where the money is', () => {
  const words = (state: string | null, extra = {}, at: string | null = '2026-12-23') =>
    payoutWords({ status: 'Delivered', isPaid: true, payout: { open: true, holdDays: 2, state: state as never, at }, ...extra }, (date) => `<${date}>`);
  const said = ({ badge, text, strong }: ReturnType<typeof words>) => `${badge}: ${text} ${strong ?? ''}`.trim();
  assert.equal(said(words('holding')), "Pending: This order's earnings are not yet available for withdrawal. The 2-day waiting period ends on <2026-12-23>.");
  assert.match(said(words('waiting', {}, null)), /^Pending: .*checking that the money has arrived/);
  assert.match(said(words('ready', {}, null)), /^Available: .*ready for withdrawal/);
  assert.match(said(words('sending', {}, null)), /^Being sent/);
  assert.equal(said(words('paid')), 'Paid to you: GreenFarm sent you this money on <2026-12-23>.');
  assert.match(said(words(null, { status: 'Packed', isPaid: false }, null)), /^Not yet: .*Then a 2-day waiting period starts\.$/);
  assert.match(said(words(null, { payout: { open: false, holdDays: 2, state: null, at: null } })), /hasn't opened withdrawals yet/);
});

test('one percentage is written once; different ones are written on each item', () => {
  const items = (...rates: (number | undefined)[]) => rates.map((commissionRate) => ({ commissionRate })) as never;
  assert.equal(sameRate(items(8, 8)), 8);
  assert.equal(sameRate(items(0, undefined)), 0);
  assert.equal(sameRate(items(8, 5)), null);
});
