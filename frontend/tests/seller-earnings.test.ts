/** The seller's Earnings page (pages/seller/lib/earnings.ts): shares, dates, names and the downloaded sheet. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { labelEvery, lastDays, sharesOf, sheetRows, SHEET_HEADER, shortName, stateLabel } from '../src/pages/seller/lib/earnings.ts';
import { columnName } from '../src/pages/admin/lib/incomeSources.ts';

test('the two shares always add up to 100', () => {
  assert.deepEqual(sharesOf(30, 0), { greenfarm: 0, seller: 100 });
  assert.deepEqual(sharesOf(200, 16), { greenfarm: 8, seller: 92 });
  assert.deepEqual(sharesOf(30, 1), { greenfarm: 3.3, seller: 96.7 });
  assert.deepEqual(sharesOf(0, 0), { greenfarm: 0, seller: 100 }, 'no sales: nothing is divided by zero');
  for (let commission = 0; commission <= 70; commission += 1) {
    const { greenfarm, seller } = sharesOf(70, commission);
    assert.equal(Math.round((greenfarm + seller) * 10), 1000, String(commission));
  }
});

test('a period of days includes today', () => {
  const now = new Date('2026-12-24T23:30:00Z');
  assert.deepEqual(lastDays(30, now), { from: '2026-11-25', to: '2026-12-24' });
  assert.deepEqual(lastDays(1, now), { from: '2026-12-24', to: '2026-12-24' });
});

test('chart columns are named by day, week and month, and long charts write fewer dates', () => {
  const name = (start: string, end: string, unit: 'day' | 'week' | 'month') => { const { label, detail } = columnName({ start: `${start}T00:00:00Z`, end: `${end}T00:00:00Z` }, unit); return [label, detail]; };
  assert.deepEqual(name('2026-12-24', '2026-12-25', 'day'), ['24 Dec', 'Thursday 24 December']);
  assert.deepEqual(name('2026-12-14', '2026-12-21', 'week'), ['14 Dec', '14 Dec to 20 Dec']);
  assert.deepEqual(name('2026-11-01', '2026-12-01', 'month'), ['Nov', 'November 2026']);
  assert.deepEqual([7, 13, 30].map(labelEvery), [1, 2, 5]);
});

test('names and the downloaded sheet', () => {
  assert.deepEqual(['MTN MoMo', 'Telecel Cash', 'AT Money', 'GCB Bank', ''].map(shortName), ['MTN', 'TC', 'AT', 'GCB', '']);
  assert.equal(stateLabel(null), 'Pending');
  const rows = sheetRows([{ _id: 'a', number: 'E1E4C9DD', at: '2026-12-21T14:33:00.000Z', sales: 30, commission: 1.5, receive: 28.5, method: 'mobile-money', state: 'ready' }, { _id: 'b', number: 'B', at: '2026-12-20T10:00:00.000Z', sales: 10, commission: 0, receive: 10, method: null, state: null }]);
  assert.deepEqual(rows, [['E1E4C9DD', '2026-12-21', 30, 1.5, 28.5, 'Mobile money', 'Ready'], ['B', '2026-12-20', 10, 0, 10, 'At the counter', 'Pending']]);
  assert.ok(rows.every((row) => row.length === SHEET_HEADER.length));
});
