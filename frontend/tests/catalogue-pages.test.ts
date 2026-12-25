/** The small rules of the admin Catalogue pages (pages/admin/lib/catalogue.ts): stock bars, waiting times, pages, rows by product. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupRows, lastRealPage, meterOf, toLimit, waiting } from '../src/pages/admin/lib/catalogue.ts';

test('a stock bar is empty only at zero, a third full at the limit, and never past full', () => {
  assert.equal(meterOf(0, 10), 0);
  assert.equal(meterOf(-2, 10), 0);
  assert.equal(meterOf(1, 100), 4); // a sliver, so 1 never looks like 0
  assert.equal(meterOf(10, 10), 33);
  assert.equal(meterOf(500, 10), 100);
  assert.equal(meterOf(5, 0), 100); // a limit of 0 doesn't divide by zero
});

test('how many more bring a size back to the limit', () => {
  assert.deepEqual([toLimit(0, 10), toLimit(7, 10), toLimit(10, 10), toLimit(40, 10)], [10, 3, 0, 0]);
});

test('a listing is late once it has waited two days', () => {
  const now = Date.parse('2026-12-25T12:00:00Z');
  assert.deepEqual(waiting('2026-12-25T08:00:00Z', now), { text: 'Came in today', late: false });
  assert.deepEqual(waiting('2026-12-24T08:00:00Z', now), { text: 'Waiting 1 day', late: false });
  assert.deepEqual(waiting('2026-12-22T08:00:00Z', now), { text: 'Waiting 3 days', late: true });
  assert.equal(waiting('2026-12-26T08:00:00Z', now).text, 'Came in today'); // a clock that runs ahead
});

test('a page past the end leads to the last one there is', () => {
  assert.equal(lastRealPage(undefined), null);
  assert.equal(lastRealPage({ page: 2, totalPages: 2 }), null);
  assert.equal(lastRealPage({ page: 9, totalPages: 2 }), 2);
  assert.equal(lastRealPage({ page: 3, totalPages: 1 }), 1);
});

test('sizes are gathered under their product, in the order of the list', () => {
  const rice = { _id: 'rice' }, eggs = { _id: 'eggs' }, row = (product: { _id: string }, key: string) => ({ key, product, option: {} }) as never;
  assert.deepEqual(groupRows<{ _id: string }>([row(rice, 'a'), row(eggs, 'b'), row(rice, 'c')]).map(({ product, rows }) => [product._id, rows.map((entry) => entry.key)]), [['rice', ['a', 'c']], ['eggs', ['b']]]);
});
