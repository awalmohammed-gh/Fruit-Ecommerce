/**
 * Vendors page redesign: the numbered pages under the vendor directory (pageList in
 * src/components/vendor/storeLinks.ts, drawn by VendorPagination). null marks a gap ("…").
 * Run: node --experimental-strip-types --test tests/*.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageList } from '../src/components/vendor/storeLinks.ts';

test('up to seven pages are all listed', () => {
  assert.deepEqual(pageList(1, 1), [1]);
  assert.deepEqual(pageList(3, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(pageList(7, 7), [1, 2, 3, 4, 5, 6, 7]);
});

test('many pages keep the first, the last and the current page with its neighbours', () => {
  assert.deepEqual(pageList(1, 20), [1, 2, 3, 4, 5, null, 20]);
  assert.deepEqual(pageList(10, 20), [1, null, 9, 10, 11, null, 20]);
  assert.deepEqual(pageList(20, 20), [1, null, 16, 17, 18, 19, 20]);
});

test('a gap never hides just one page', () => {
  assert.deepEqual(pageList(4, 20), [1, 2, 3, 4, 5, null, 20]);
  assert.deepEqual(pageList(17, 20), [1, null, 16, 17, 18, 19, 20]);
  assert.deepEqual(pageList(5, 9), [1, null, 4, 5, 6, null, 9]);
  assert.deepEqual(pageList(3, 8), [1, 2, 3, 4, 5, null, 8]);
});
