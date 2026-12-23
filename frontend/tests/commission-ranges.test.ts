/** Price ranges on screen (utils/commissionRanges.ts) follow the server's rules (backend/services/commission.ts). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { costsMore, dropsIn, gapsIn, outsideRanges, rateAt, readCedis, readRanges, type RatePlace } from '../src/utils/commissionRanges.ts';

const range = (from: number, below: number | null, rate: number) => ({ from: from * 100, below: below === null ? null : below * 100, rate });
const place = (from: RatePlace['from'], rate: number | null, ...bands: RatePlace['bands']): RatePlace => ({ from, rate, bands });
const normal = place('normal', 8, range(0, 50, 2), range(50, 150, 4));

test('the most exact place that says something about the price decides', () => {
  const places = [place('size', null, range(100, 200, 0)), place('category', null), normal];
  assert.deepEqual(rateAt(places, 4999), { rate: 2, from: 'normal', band: range(0, 50, 2) });
  assert.equal(rateAt(places, 5000).rate, 4);
  assert.deepEqual(rateAt(places, 10000), { rate: 0, from: 'size', band: range(100, 200, 0) });
  assert.deepEqual(rateAt(places, 20000), { rate: 8, from: 'normal' });
  assert.deepEqual(rateAt([place('normal', null)], 100), { rate: 0, from: 'none' });
});

test('gaps are the prices no range holds', () => {
  assert.deepEqual(gapsIn([]), []);
  assert.deepEqual(gapsIn([range(0, null, 5)]), []);
  assert.deepEqual(gapsIn([range(10, 50, 2), range(50, 80, 3), range(100, 200, 4)]), [{ from: 0, below: 1000 }, { from: 8000, below: 10000 }, { from: 20000, below: null }]);
});

test('a gap is split where a more general place changes the answer', () => {
  const places = [place('size', null, range(300, null, 0)), place('product', null, range(200, null, 1)), place('category', 5, range(0, 100, 3))];
  assert.deepEqual(outsideRanges(places).map(({ from, below, found }) => [from, below, found.rate, found.from]), [[0, 10000, 3, 'category'], [10000, 20000, 5, 'category'], [20000, 30000, 1, 'product']]);
  assert.deepEqual(outsideRanges([place('category', 5, range(10, 20, 1)), normal]).map(({ from, below, found }) => [from, below, found.rate]), [[0, 1000, 5], [2000, null, 5]], 'its own percentage is one answer');
});

test('a drop says what the seller loses at an edge and the price that makes up for it', () => {
  const [first, second] = dropsIn([normal]);
  assert.deepEqual(first, { at: 5000, before: 4899, after: 4800, enough: 5103 });
  assert.equal(second!.at, 15000);
  assert.deepEqual(dropsIn([place('normal', 2, range(0, 50, 8))]), [], 'a lower percentage above costs nobody anything');
  // The dearer range ends before the price that would make up for it.
  assert.equal(dropsIn([place('normal', 20, range(0, 50, 2), range(50, 51, 10))])[0]!.enough, null);
});

test('more at any price is an increase', () => {
  assert.equal(costsMore([normal], [place('normal', 8, range(0, 50, 2))]), true, 'taking a cheaper range away');
  assert.equal(costsMore([normal], [place('normal', 8, range(0, 50, 1), range(50, 150, 4))]), false);
  assert.equal(costsMore([place('category', null), normal], [place('category', 3), normal]), true, 'more for cheap goods, less for the others');
});

test('typed ranges are read in order, and each problem names its row', () => {
  const row = (id: number, from: string, below: string, rate: string) => ({ id, from, below, rate });
  const good = readRanges([row(1, '50', '', '4'), row(2, '0', '50', '0')], 50);
  assert.deepEqual([good.bands, good.problems.size], [[range(0, 50, 0), range(50, null, 4)], 0]);
  const bad = readRanges([row(1, '', '5', '1'), row(2, '5', 'x', '1'), row(3, '9', '9', '1'), row(4, '1', '2', '51'), row(5, '10', '', '1'), row(6, '20', '30', '1')], 50);
  assert.deepEqual([...bad.problems.keys()].sort(), [1, 2, 3, 4, 6]);
  assert.equal(readCedis('49.99'), 4999);
  assert.equal(readCedis('8.29'), 829);
  for (const wrong of ['', '-1', '1.234', 'abc', '1000001']) assert.equal(readCedis(wrong), null);
});
