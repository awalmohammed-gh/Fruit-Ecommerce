/** What a seller sees while typing a price (utils/sellerCommission.ts, commissionRanges.ts) follows backend/services/commission.ts. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { betterBelow, rateAt, stepsIn, type RatePlace } from '../src/utils/commissionRanges.ts';
import { nextChange, placesOf, type CommissionInfo } from '../src/utils/sellerCommission.ts';
import { split } from '../src/utils/commission.ts';

const range = (from: number, below: number | null, rate: number) => ({ from: from * 100, below: below === null ? null : below * 100, rate });
const place = (rate: number | null, bands: ReturnType<typeof range>[] = []) => ({ rate, bands });
const info: CommissionInfo = {
  on: true, startsAt: '2027-01-01T00:00:00.000Z', normal: place(10), categories: { grains: place(5), fruit: place(0), roots: place(null, [range(0, 50, 2), range(50, 150, 4)]) },
  product: { ...place(8), sizes: { big: place(0), small: place(12.5), sack: place(null, [range(200, null, 1)]) } }, upcoming: [],
};
const rate = (set: CommissionInfo, category: string, size: string | null, price = 20) => rateAt(placesOf(set, category, size), price * 100).rate;

test('the most exact percentage counts, and 0 is a real one', () => {
  assert.deepEqual(['small', 'big', 'other', null].map((size) => rate(info, 'grains', size)), [12.5, 0, 8, 8]);
  const other = { ...info, product: null };
  assert.deepEqual(['grains', 'fruit', 'tubers'].map((category) => rate(other, category, null)), [5, 0, 10]);
  assert.equal(rate({ ...info, product: { ...place(null), sizes: {} } }, 'grains', 'big'), 5);
  assert.equal(rate({ ...other, normal: place(null) }, 'tubers', null), 0);
});

test('a price range counts before the one percentage, and prices outside it ask the next place', () => {
  const other = { ...info, product: null };
  assert.deepEqual([0.5, 49.99, 50, 149.99, 150].map((price) => rate(other, 'roots', null, price)), [2, 2, 4, 4, 10]);
  assert.deepEqual([199.99, 200].map((price) => rate(info, 'grains', 'sack', price)), [8, 1]);
});

test('an announced increase shows only where it changes the price typed', () => {
  const planned: CommissionInfo = { ...info, product: null, upcoming: [
    { from: '2027-02-01T00:00:00.000Z', normal: place(12), categories: info.categories, product: null },
    { from: '2027-02-05T00:00:00.000Z', normal: place(12), categories: { ...info.categories, grains: place(5, [range(100, null, 6)]) }, product: null },
  ] };
  const next = (category: string, price: number) => { const change = nextChange(planned, category, null, price * 100); return change && [change.from.slice(0, 10), change.rate]; };
  assert.deepEqual([next('tubers', 20), next('grains', 20), next('grains', 100), next('fruit', 20), next('roots', 20)], [['2027-02-01', 12], null, ['2027-02-05', 6], null, null]);
  assert.equal(nextChange(info, 'grains', null, 2000), null);
});

const roots: RatePlace[] = placesOf({ ...info, product: null }, 'roots', null);
test('every price is listed once, and neighbours with the same percentage are one line', () => {
  assert.deepEqual(stepsIn(roots), [range(0, 50, 2), range(50, 150, 4), range(150, null, 10)]);
  assert.deepEqual(stepsIn([{ from: 'normal', rate: 4, bands: [range(50, 150, 4)] }]), [range(0, null, 4)]);
});

test('a seller is told when a lower price pays more, and never otherwise', () => {
  assert.deepEqual(betterBelow(roots, 5000), { price: 4999, receive: 4899, enough: 5103 });
  assert.equal(betterBelow(roots, 4999), null);
  assert.equal(betterBelow(roots, 5103), null, 'from here they receive as much again');
  assert.equal(betterBelow([{ from: 'normal', rate: 5, bands: [] }], 5000), null);
  // Every price, checked one by one: the warning is right about the best lower price, and about the way up.
  const receives = (price: number) => Math.round(split(price / 100, rateAt(roots, price).rate).receive * 100);
  let best = 0;
  for (let price = 1; price <= 20_000; price += 1) {
    const better = betterBelow(roots, price);
    assert.equal(!!better, best > receives(price), String(price));
    if (better) {
      assert.deepEqual([better.receive, receives(better.price)], [best, best]);
      if (better.enough) assert.ok(better.enough > price && receives(better.enough) >= best && receives(better.enough - 1) < best);
    }
    best = Math.max(best, receives(price));
  }
});
