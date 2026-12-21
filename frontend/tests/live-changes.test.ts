import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChangeWatcher, isEditing, movedAreas, type ChangeMarks, type WatchClock } from '../src/utils/liveChanges.ts';

/** A clock the test drives: `tick()` runs the timer, `show()` / `hide()` change the tab's visibility. */
function fakeClock() {
  let now = 0, visible = true;
  const timers = new Set<() => void>(), shown = new Set<() => void>(), periods: number[] = [];
  const clock: WatchClock = {
    now: () => now,
    visible: () => visible,
    every: (run, ms) => { periods.push(ms); timers.add(run); return () => timers.delete(run); },
    onVisible: (run) => { shown.add(run); return () => shown.delete(run); },
  };
  return {
    clock,
    timers: () => timers.size,
    periods,
    tick: (ms = 10_000) => { now += ms; for (const run of [...timers]) run(); },
    hide: () => { visible = false; },
    show: (after = 0) => { now += after; visible = true; for (const run of [...shown]) run(); },
  };
}
/** A server whose answer the test sets, counting the requests. */
function fakeServer(start: ChangeMarks) {
  let marks = start, fail = false;
  const server = { asked: 0, set: (next: ChangeMarks) => { marks = next; }, failNext: () => { fail = true; } };
  const load = async () => {
    server.asked += 1;
    if (fail) { fail = false; throw new Error('offline'); }
    return marks;
  };
  return { server, load };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('only a moved mark counts: not the first answer, not an area that just appeared', () => {
  assert.deepEqual(movedAreas(null, { orders: '5' }), []);
  assert.deepEqual(movedAreas({ orders: '5' }, { orders: '5' }), []);
  assert.deepEqual(movedAreas({ orders: '5' }, { orders: '6' }), ['orders']);
  assert.deepEqual(movedAreas({}, { orders: '6' }), []);
  assert.deepEqual(movedAreas({ orders: '5' }, {}), []);
});

test('listeners reload when their area moves, and only then', async () => {
  const time = fakeClock(), { server, load } = fakeServer({ orders: '1' });
  const watcher = new ChangeWatcher(load, time.clock);
  let reloads = 0;
  const stop = watcher.subscribe('orders', () => { reloads += 1; });
  await settle();
  assert.equal(server.asked, 1, 'asks once at the start');
  assert.equal(reloads, 0, 'the first answer is only the starting point');
  time.tick(); await settle();
  assert.equal(reloads, 0, 'nothing changed: no reload');
  server.set({ orders: '2' });
  time.tick(); await settle();
  assert.equal(reloads, 1, 'a moved mark reloads');
  time.tick(); await settle();
  assert.equal(reloads, 1, 'once per change');
  stop();
  assert.equal(time.timers(), 0, 'nobody listening: the timer stops');
});

test('many screens share one request', async () => {
  const time = fakeClock(), { server, load } = fakeServer({ orders: '1' });
  const watcher = new ChangeWatcher(load, time.clock);
  const reloaded: string[] = [];
  const stops = ['list', 'badges', 'dashboard'].map((name) => watcher.subscribe('orders', () => reloaded.push(name)));
  await settle();
  assert.equal(server.asked, 1);
  server.set({ orders: '2' });
  time.tick(); await settle();
  assert.equal(server.asked, 2, 'one request per check, however many screens listen');
  assert.deepEqual(reloaded.sort(), ['badges', 'dashboard', 'list']);
  stops[0]!();
  assert.equal(time.timers(), 1, 'still running while someone listens');
  stops[1]!(); stops[2]!();
  assert.equal(time.timers(), 0);
});

test('nothing is asked while the tab is hidden; coming back checks at once', async () => {
  const time = fakeClock(), { server, load } = fakeServer({ orders: '1' });
  const watcher = new ChangeWatcher(load, time.clock);
  let reloads = 0;
  watcher.subscribe('orders', () => { reloads += 1; });
  await settle();
  time.hide();
  server.set({ orders: '2' });
  time.tick(); time.tick(); time.tick(); await settle();
  assert.equal(server.asked, 1, 'hidden: no requests');
  time.show(); await settle();
  assert.equal(server.asked, 2, 'visible again: one check straight away');
  assert.equal(reloads, 1, 'and the change made meanwhile reloads');
  time.show(500); await settle();
  assert.equal(server.asked, 2, 'switching back and forth quickly asks no more');
});

test('a failed check is skipped quietly and the next one catches up', async () => {
  const time = fakeClock(), { server, load } = fakeServer({ orders: '1' });
  const watcher = new ChangeWatcher(load, time.clock);
  let reloads = 0;
  watcher.subscribe('orders', () => { reloads += 1; });
  await settle();
  server.set({ orders: '2' });
  server.failNext();
  time.tick(); await settle();
  assert.equal(reloads, 0);
  time.tick(); await settle();
  assert.equal(reloads, 1);
});

test('after everyone leaves, the next screen starts from a fresh mark', async () => {
  const time = fakeClock(), { server, load } = fakeServer({ orders: '1' });
  const watcher = new ChangeWatcher(load, time.clock);
  let reloads = 0;
  const stop = watcher.subscribe('orders', () => { reloads += 1; });
  await settle();
  stop();
  server.set({ orders: '2' });
  watcher.subscribe('orders', () => { reloads += 1; });
  await settle();
  assert.equal(reloads, 0, 'the new screen loaded its own data: no reload for the change made before it opened');
  server.set({ orders: '3' });
  time.tick(); await settle();
  assert.equal(reloads, 1);
});

test('a screen following orders and products reloads once when both move; each area only its own listeners', async () => {
  const time = fakeClock(), { server, load } = fakeServer({ orders: '1', products: '1' });
  const watcher = new ChangeWatcher(load, time.clock);
  let both = 0, stockOnly = 0, ordersOnly = 0;
  const dashboard = () => { both += 1; };
  watcher.subscribe('orders', dashboard);
  watcher.subscribe('products', dashboard);
  watcher.subscribe('products', () => { stockOnly += 1; });
  watcher.subscribe('orders', () => { ordersOnly += 1; });
  await settle();
  server.set({ orders: '2', products: '2' });
  time.tick(); await settle();
  assert.deepEqual([both, stockOnly, ordersOnly], [1, 1, 1], 'a checkout moves both: the dashboard reloads once');
  server.set({ orders: '2', products: '3' });
  time.tick(); await settle();
  assert.deepEqual([both, stockOnly, ordersOnly], [2, 2, 1], 'a stock change: the orders screens stay as they are');
});

test('typing in a field holds the reload back; buttons, ticks and read-only fields do not', () => {
  for (const type of ['text', 'number', 'search', 'email', 'tel', undefined]) assert.equal(isEditing({ tagName: 'INPUT', type }), true, String(type));
  assert.equal(isEditing({ tagName: 'TEXTAREA' }), true);
  assert.equal(isEditing({ tagName: 'SELECT' }), true);
  assert.equal(isEditing({ tagName: 'DIV', isContentEditable: true }), true);
  for (const type of ['checkbox', 'radio', 'submit', 'button', 'file']) assert.equal(isEditing({ tagName: 'INPUT', type }), false, type);
  assert.equal(isEditing({ tagName: 'BUTTON' }), false);
  assert.equal(isEditing({ tagName: 'A' }), false);
  assert.equal(isEditing({ tagName: 'BODY' }), false);
  assert.equal(isEditing({ tagName: 'INPUT', type: 'text', readOnly: true }), false);
  assert.equal(isEditing({ tagName: 'INPUT', type: 'text', disabled: true }), false);
  assert.equal(isEditing(null), false);
});

test('every 10 s by default; a source that rarely changes (a business status) can ask every 30 s', () => {
  const quick = fakeClock(), slow = fakeClock(), { load } = fakeServer({ business: '1' });
  new ChangeWatcher(load, quick.clock).subscribe('orders', () => undefined);
  new ChangeWatcher(load, slow.clock, 30_000).subscribe('business', () => undefined);
  assert.deepEqual(quick.periods, [10_000]);
  assert.deepEqual(slow.periods, [30_000]);
});
