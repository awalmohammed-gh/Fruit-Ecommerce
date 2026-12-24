/** The rider's Delivery History page (src/utils/riderHistory.ts): what a period means, its words, and the days. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { byDay, dayName, lengthWords, minutesToDoor, outcomeFrom, periodFrom, periodName, periodRange } from '../src/utils/riderHistory.ts';
import type { PartnerDelivery } from '../src/frontApisRoute/delivery.ts';

const now = Date.parse('2026-12-24T23:30:00Z');

test('a period is whole days up to today, and an unknown word is all time', () => {
  assert.deepEqual(periodRange('today', {}, now), { from: '2026-12-24', to: '2026-12-24' });
  assert.deepEqual(periodRange('7-days', {}, now), { from: '2026-12-18', to: '2026-12-24' });
  assert.deepEqual(periodRange('30-days', {}, now), { from: '2026-11-25', to: '2026-12-24' });
  assert.deepEqual(periodRange('', { from: '2026-01-01' }, now), {});
  assert.deepEqual([periodFrom('7-days'), periodFrom('year'), periodFrom(null)], ['7-days', '', '']);
  assert.deepEqual([outcomeFrom('Closed'), outcomeFrom('Assigned')], ['Closed', '']);
});

test('chosen dates: one or both, turned when they are the wrong way round', () => {
  assert.deepEqual(periodRange('dates', { from: '2026-12-09', to: '2026-12-01' }, now), { from: '2026-12-01', to: '2026-12-09' });
  assert.deepEqual(periodRange('dates', { from: '2026-12-01', to: '' }, now), { from: '2026-12-01' });
  assert.deepEqual(periodRange('dates', { from: '', to: '' }, now), {});
});

test('days and periods as people say them', () => {
  assert.deepEqual(['2026-12-24', '2026-12-23', '2026-12-22', '2025-12-31'].map((date) => dayName(date, now)), ['Today', 'Yesterday', 'Tuesday 22 December', 'Wednesday, 31 December 2025']);
  assert.equal(periodName({}, now), 'All time');
  assert.equal(periodName({ from: '2026-12-24', to: '2026-12-24' }, now), 'Today');
  assert.equal(periodName({ from: '2026-12-18', to: '2026-12-24' }, now), '18 Dec to 24 Dec 2026');
  assert.equal(periodName({ from: '2025-12-18', to: '2026-01-02' }, now), '18 Dec 2025 to 2 Jan 2026');
  assert.deepEqual([periodName({ from: '2026-12-01' }, now), periodName({ to: '2026-12-01' }, now)], ['Since 1 Dec 2026', 'Until 1 Dec 2026']);
});

test('deliveries stand under the day they ended, in the order they came', () => {
  const row = (_id: string, completedAt: string | null) => ({ _id, completedAt, assignedAt: '2026-12-20T08:00:00Z' }) as PartnerDelivery;
  const days = byDay([row('a', '2026-12-24T00:00:00Z'), row('b', '2026-12-23T23:59:00Z'), row('c', '2026-12-23T08:00:00Z'), row('d', null)]);
  assert.deepEqual(days.map(({ date, rows }) => [date, rows.map(({ _id }) => _id).join('')]), [['2026-12-24', 'a'], ['2026-12-23', 'bc'], ['2026-12-20', 'd']]);
});

test('the time from pickup to the door, only for a delivered order whose pickup is known', () => {
  const steps = [{ status: 'Picked Up', at: '2026-12-24T10:00:00Z' }] as PartnerDelivery['history'];
  assert.equal(minutesToDoor({ status: 'Delivered', completedAt: '2026-12-24T10:38:20Z', history: steps }), 38);
  assert.equal(minutesToDoor({ status: 'Delivered', completedAt: '2026-12-24T10:00:05Z', history: steps }), 1);
  assert.equal(minutesToDoor({ status: 'Failed Delivery', completedAt: '2026-12-24T10:38:20Z', history: steps }), null);
  assert.equal(minutesToDoor({ status: 'Delivered', completedAt: '2026-12-24T10:38:20Z', history: [] }), null);
  assert.deepEqual([38, 60, 135].map(lengthWords), ['38 min', '1 h', '2 h 15 min']);
});
