/** The rider's Earnings page (src/utils/riderEarnings.ts): its periods, the chart's bars and the comparison. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { chartTop, comparison, earningBars, earningPeriodFrom, earningRange } from '../src/utils/riderEarnings.ts';

const now = Date.parse('2026-12-24T23:30:00Z');

test('a period and the same number of days just before it', () => {
  assert.deepEqual(earningRange('', now), { now: { from: '2026-12-18', to: '2026-12-24' }, before: { from: '2026-12-11', to: '2026-12-17' } });
  assert.deepEqual(earningRange('30-days', now), { now: { from: '2026-11-25', to: '2026-12-24' }, before: { from: '2026-10-26', to: '2026-11-24' } });
  assert.deepEqual(earningRange('12-months', now), { now: { from: '2026-01-01', to: '2026-12-24' }, before: { from: '2025-01-01', to: '2025-12-31' } });
  assert.deepEqual(earningRange('12-months', Date.parse('2026-03-31T10:00:00Z')).now, { from: '2025-04-01', to: '2026-03-31' }, 'the 31st does not skip a shorter month');
  assert.deepEqual([earningPeriodFrom('30-days'), earningPeriodFrom('year'), earningPeriodFrom(null)], ['30-days', '', '']);
});

test('one bar per day, the empty days too, oldest first', () => {
  const bars = earningBars('', [{ date: '2026-12-24', delivered: 2, earned: 25.5 }, { date: '2026-12-20', delivered: 1, earned: 0 }, { date: '2026-12-01', delivered: 9, earned: 90 }], now);
  assert.deepEqual(bars.map(({ short, delivered, earned }) => [short, delivered, earned]),
    [['Fri', 0, 0], ['Sat', 0, 0], ['Sun', 1, 0], ['Mon', 0, 0], ['Tue', 0, 0], ['Wed', 0, 0], ['Thu', 2, 25.5]]);
  assert.deepEqual([bars[6]!.name, bars[6]!.from, bars[6]!.to], ['Today', '2026-12-24', '2026-12-24']);
  assert.equal(earningBars('30-days', [], now).length, 30);
});

test('twelve months add up their days, and the last one ends today', () => {
  const bars = earningBars('12-months', [{ date: '2026-12-24', delivered: 1, earned: 0.1 }, { date: '2026-12-01', delivered: 1, earned: 0.2 }, { date: '2026-02-28', delivered: 3, earned: 30 }], now);
  assert.equal(bars.length, 12);
  assert.deepEqual([bars[0]!.name, bars[0]!.from, bars[0]!.to], ['January 2026', '2026-01-01', '2026-01-31']);
  assert.deepEqual([bars[1]!.to, bars[1]!.earned], ['2026-02-28', 30]);
  assert.deepEqual([bars[11]!.to, bars[11]!.delivered, bars[11]!.earned], ['2026-12-24', 2, 0.3]);
});

test('more, less or the same as before, and nothing to say without a before', () => {
  assert.deepEqual(comparison(30.3, 10.1), { way: 'up', amount: 20.2 });
  assert.deepEqual(comparison(0, 12.5), { way: 'down', amount: 12.5 });
  assert.deepEqual(comparison(5, 5), { way: 'same', amount: 0 });
  assert.equal(comparison(5, 0), null);
});

test('the chart ends at a round number no bar goes over', () => {
  assert.deepEqual([0, 0.75, 7, 10, 23, 41, 99, 120].map(chartTop), [10, 1, 10, 10, 40, 50, 100, 200]);
});
