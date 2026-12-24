/**
 * The rider's dashboard: open deliveries as stops (utils/riderRun.ts), and live location that goes on between pages and
 * ends when it should (utils/locationShare.ts).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PartnerDelivery } from '../src/frontApisRoute/delivery.ts';
import type { DeliveryStatus, TripSummary } from '../src/types/index.ts';
import { groupStops, moneyAtDoor, orderWords, partHoldingUp, planRun, reachedAt, routePlaces, sellerOf, stopTask, whenWords } from '../src/utils/riderRun.ts';
import { addressWords, riderQuiet, roadMap, routeDirections, routeMap } from '../src/utils/delivery.ts';
import { createLocationShare, findMe } from '../src/utils/locationShare.ts';

type Part = [id: string, seller: string, status: DeliveryStatus | null, total: number, orderStatus?: string];
const trip = (parts: Part[]): TripSummary => {
  const live = parts.filter(([, , , , status]) => status !== 'Cancelled');
  const total = live.reduce((sum, [, , , amount]) => sum + amount, 0);
  return { number: 'T1', checkout: 'c1', total, due: total,
    parts: parts.map(([_id, seller, deliveryStatus, amount, status]) => ({ _id, number: _id.toUpperCase(), seller, status: (status ?? 'Assigned') as 'Assigned', deliveryStatus, isPaid: false, total: amount, items: [] })) };
};
const delivery = (id: string, status: DeliveryStatus, { at = '10:00', total = 50, name = 'Ama Owusu', travels = null as TripSummary | null, isPaid = false, seller = '' } = {}): PartnerDelivery => ({
  _id: `d-${id}`, status, assignedAt: `2026-12-24T${at}:00.000Z`, completedAt: null, notes: '', failureReason: '', updatedAt: '',
  history: [{ status, note: '', by: 'partner', at: `2026-12-24T${at}:30.000Z` }],
  order: { _id: id, number: id.toUpperCase(), total, deliveryFee: 0, tax: 0, paymentMethod: 'cash', isPaid, items: [{ name: 'Yam', unit: '1kg', quantity: 2, price: total / 2 }], recipient: { name, phone: '0241234567' },
    address: { line1: '4 Oxford Street', line2: '', city: 'Accra', region: 'Greater Accra', digitalAddress: '', landmark: '' },
    pickup: seller ? { name: seller, logo: '', verified: false, phone: '020', address: '12 Market Road', city: 'Accra', region: 'Greater Accra', digitalAddress: '', directions: '' } : null, trip: travels },
});

test("several sellers' parts for one customer are one stop, and the part furthest behind comes next", () => {
  const travels = trip([['a', 'GreenFarm', 'Picked Up', 125], ['b', 'Accra Fresh', 'Accepted', 59]]);
  const stops = groupStops([delivery('b', 'Accepted', { travels, total: 59, seller: 'Accra Fresh' }), delivery('a', 'Picked Up', { travels, total: 125 })]);
  assert.equal(stops.length, 1);
  assert.deepEqual(stops[0]!.parts.map(sellerOf), ['GreenFarm', 'Accra Fresh'], "in the order's own order");
  assert.equal(stops[0]!.next._id, 'd-b');
  const task = stopTask(stops[0]!);
  assert.deepEqual([task.kind, task.title, task.pickup?.address], ['collect', 'Collect from Accra Fresh', '12 Market Road']);
  assert.equal(moneyAtDoor(stops[0]!), 184, 'one payment for both parts');
  assert.deepEqual(stops[0]!.missing, []);
});

test('two trips from one checkout stay two stops', () => {
  const one = trip([['a', 'GreenFarm', 'Assigned', 10], ['b', 'Accra Fresh', 'Assigned', 10]]), two = trip([['c', 'Lake Farm', 'Assigned', 10], ['d', 'Volta Farm', 'Assigned', 10]]);
  assert.equal(groupStops([delivery('a', 'Assigned', { travels: one }), delivery('c', 'Assigned', { travels: two }), delivery('d', 'Assigned', { travels: two }), delivery('b', 'Assigned', { travels: one })]).length, 2);
});

test('the run starts with the stop furthest along, then the accepted ones, and new ones wait for an answer', () => {
  const run = planRun([delivery('new', 'Assigned', { at: '08:00' }), delivery('late', 'Accepted', { at: '09:30' }), delivery('early', 'Accepted', { at: '09:00' }), delivery('road', 'On The Way', { at: '11:00' })]);
  assert.deepEqual([run.current?.next._id, run.later.map((stop) => stop.next._id), run.fresh.map((stop) => stop.next._id)], ['d-road', ['d-early', 'd-late'], ['d-new']]);
  assert.deepEqual(planRun([]), { current: null, later: [], fresh: [] });
  assert.deepEqual(['Accepted', 'Picked Up', 'On The Way'].map((status) => stopTask(groupStops([delivery('x', status as DeliveryStatus)])[0]!).title),
    ['Collect from GreenFarm', 'Take it to Ama Owusu', 'Deliver to Ama Owusu']);
});

test('a collected part says what it waits for, as the server would refuse it', () => {
  const waiting = trip([['a', 'GreenFarm', 'Picked Up', 10], ['b', 'Accra Fresh', 'Accepted', 10]]);
  assert.match(partHoldingUp(delivery('a', 'Picked Up', { travels: waiting })), /^Collect Accra Fresh's part \(#B\) first/);
  assert.equal(partHoldingUp(delivery('b', 'Accepted', { travels: waiting })), '', 'the part to collect has its own button');
  const elsewhere = trip([['a', 'GreenFarm', 'Picked Up', 10], ['b', 'Accra Fresh', null, 10]]);
  assert.match(partHoldingUp(delivery('a', 'Picked Up', { travels: elsewhere })), /isn't with you yet. Call GreenFarm/);
  assert.deepEqual(groupStops([delivery('a', 'Picked Up', { travels: elsewhere })])[0]!.missing, [{ _id: 'b', number: 'B', seller: 'Accra Fresh' }]);
  const cancelled = trip([['a', 'GreenFarm', 'Picked Up', 10], ['b', 'Accra Fresh', null, 10, 'Cancelled']]);
  assert.equal(partHoldingUp(delivery('a', 'Picked Up', { travels: cancelled })), '', 'a cancelled part holds nothing up');
  assert.deepEqual(groupStops([delivery('a', 'Picked Up', { travels: cancelled })])[0]!.missing, []);
  assert.equal(partHoldingUp(delivery('a', 'Picked Up')), '', 'an order travelling alone');
});

test('money, times and order numbers', () => {
  assert.equal(moneyAtDoor(groupStops([delivery('a', 'On The Way', { isPaid: true })])[0]!), 0);
  assert.equal(moneyAtDoor(groupStops([delivery('a', 'On The Way', { total: 75.5 })])[0]!), 75.5);
  assert.equal(reachedAt(delivery('a', 'Picked Up'), 'Picked Up'), '2026-12-24T10:00:30.000Z');
  assert.equal(reachedAt(delivery('a', 'Accepted'), 'Picked Up'), null);
  const now = new Date('2026-12-24T18:00:00Z');
  assert.deepEqual(['2026-12-24T16:04:00Z', '2026-12-23T16:04:00Z'].map((at) => whenWords(at, now)), ['at 16:04', 'on 23 Dec at 16:04'], "yesterday's work says so");
  assert.equal(orderWords(delivery('a', 'Assigned')), 'order #A');
  assert.equal(orderWords(delivery('a', 'Assigned', { travels: trip([['a', 'A', 'Assigned', 1], ['b', 'B', 'Assigned', 1], ['c', 'C', 'Assigned', 1]]) })), 'orders #A, #B and #C');
});

test('live location starts by itself at pickup, goes on until nothing is carried, and a lost signal does not end it', async () => {
  type Spot = { coords: { latitude: number; longitude: number } };
  let found: (spot: Spot) => void = () => {}, failed: (problem: { code: number }) => void = () => {}, watching = 0;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { geolocation: {
    watchPosition: (ok: typeof found, bad: typeof failed) => { found = ok; failed = bad; watching += 1; return 7; }, clearWatch: () => { watching -= 1; } } } });
  const sent: string[] = [], gone = new Set<string>();
  let refusals = 0, changes = 0;
  const share = createLocationShare(async (id) => { sent.push(id); return !gone.has(id); }, () => { refusals += 1; });
  share.subscribe(() => { changes += 1; });
  const here = { coords: { latitude: 5.6, longitude: -0.18 } }, answered = () => new Promise((done) => setTimeout(done));

  share.start();
  assert.deepEqual([share.state(), watching], ['off', 0], 'nothing carried: nothing to share');
  share.carry(['one', 'two']); share.carry(['one', 'two']); share.start();
  assert.deepEqual([share.state(), watching], ['on', 1], 'on by itself, with one watch only');
  found(here); found(here);
  assert.deepEqual(sent, ['one', 'two'], 'at most once every 15 seconds');
  failed({ code: 2 }); failed({ code: 3 });
  assert.deepEqual([share.state(), refusals], ['on', 0], 'no signal: keeps looking');

  // The server says one is finished, then the other: sharing ends without a page being open.
  share.stop(); gone.add('one'); share.carry(['one', 'two']); found(here); await answered();
  assert.equal(share.state(), 'on');
  share.stop(); gone.add('two'); share.carry(['two']); found(here); await answered();
  assert.deepEqual([share.state(), watching, sent.at(-1)], ['off', 0, 'two']);

  // Refused: said once, not asked again on every page, only when the rider tries again.
  share.carry(['three']); failed({ code: 1 }); share.carry(['three']);
  assert.deepEqual([share.state(), refusals, watching], ['blocked', 1, 0]);
  share.start();
  assert.deepEqual([share.state(), watching], ['on', 1]);

  // Signed out while a position was on its way: its answer must not start the sharing again.
  share.stop(); share.carry(['one', 'three']); found(here); share.stop(); await answered();
  assert.deepEqual([share.state(), watching], ['off', 0]);
  assert.ok(changes > 0);
});

test('the route goes from every pickup to the customer, and what is collected is marked', () => {
  const travels = trip([['a', 'GreenFarm', 'Picked Up', 125], ['b', 'Accra Fresh', 'Accepted', 59]]);
  const [stop] = groupStops([delivery('a', 'Picked Up', { travels }), delivery('b', 'Accepted', { travels, seller: 'Accra Fresh' })]);
  assert.deepEqual(routePlaces(stop!, 'Spintex Road, Accra, Ghana').map(({ kind, name, address, done }) => [kind, name, address, done]), [
    ['Pickup', 'GreenFarm', 'Spintex Road, Accra, Ghana', true],
    ['Pickup', 'Accra Fresh', '12 Market Road, Accra, Greater Accra', false],
    ['Drop-off', 'Ama Owusu', '4 Oxford Street, Accra, Greater Accra', false],
  ]);
});

test('map links name every address in order, and never the GPS code', () => {
  const home = { line1: '4 Oxford Street', line2: 'Osu', city: 'Accra', region: 'Greater Accra', digitalAddress: 'GA-183-8164', landmark: 'Blue gate' };
  assert.equal(new URL(routeDirections([addressWords(home)])).searchParams.get('destination'), '4 Oxford Street, Osu, Accra, Greater Accra, Ghana');
  const road = new URL(routeDirections(['Spintex Road, Accra, Ghana', '12 Market Road, Accra', '4 Oxford Street, Accra'])).searchParams;
  assert.deepEqual([road.get('waypoints'), road.get('destination')], ['Spintex Road, Accra, Ghana|12 Market Road, Accra, Ghana', '4 Oxford Street, Accra, Ghana']);
  const map = new URL(routeMap(['Spintex Road, Accra, Ghana', '12 Market Road, Accra', '4 Oxford Street, Accra']));
  assert.deepEqual([map.searchParams.get('saddr'), map.searchParams.get('daddr')], ['Spintex Road, Accra, Ghana', '12 Market Road, Accra, Ghana to:4 Oxford Street, Accra, Ghana']);
  assert.equal(new URL(routeMap(['4 Oxford Street, Accra'])).searchParams.get('q'), '4 Oxford Street, Accra, Ghana', 'one address: a pin');
});

test('the road map starts where the phone is, or shows the address alone when that is not known', () => {
  const road = new URL(roadMap('4 Oxford Street, Accra', { lat: 5.5600004, lng: -0.205 })).searchParams;
  assert.deepEqual([road.get('saddr'), road.get('daddr'), road.get('output')], ['5.56000,-0.20500', '4 Oxford Street, Accra, Ghana', 'embed']);
  assert.equal(roadMap('4 Oxford Street, Accra', null), routeMap(['4 Oxford Street, Accra']));
});

test('a customer is told when the rider was not seen for more than three minutes', () => {
  const now = Date.parse('2026-12-24T12:10:00Z');
  assert.equal(riderQuiet('2026-12-24T12:08:00Z', now), false);
  assert.equal(riderQuiet('2026-12-24T12:06:59Z', now), true);
});

test('finding the phone once: its position, or null when it refuses, never answers or has no location', async (t) => {
  const phone = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
  t.after(() => Object.defineProperty(globalThis, 'navigator', phone));
  const answering = (getCurrentPosition?: (found: (at: object) => void, failed: (why: object) => void) => void) =>
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: getCurrentPosition ? { geolocation: { getCurrentPosition } } : {} });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  answering((found) => found({ coords: { latitude: 5.6, longitude: -0.2, accuracy: 8 } }));
  assert.deepEqual(await findMe(), { lat: 5.6, lng: -0.2 });
  answering((_found, failed) => failed({ code: 1 }));
  assert.equal(await findMe(), null);
  answering(() => {});
  const ignored = findMe(); t.mock.timers.tick(10_000);
  assert.equal(await ignored, null, 'the question was never answered');
  answering();
  assert.equal(await findMe(), null);
});
