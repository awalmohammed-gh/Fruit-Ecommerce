/** Percentages on screen (utils/commission.ts) follow the server's rules (backend/services/commission.ts). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { commissionRate, nextCommission, percentText, readPercent, split, taxLabel, type CommissionInfo } from '../src/utils/commission.ts';

const info: CommissionInfo = { on: true, startsAt: '2027-01-01T00:00:00.000Z', normal: 10, categories: { grains: 5, fruit: 0 }, product: { rate: 8, sizes: { big: 0, small: 12.5 } }, upcoming: [] };

test('the most exact percentage counts, and 0 is a real one', () => {
  assert.equal(commissionRate(info, 'grains', 'small'), 12.5);
  assert.equal(commissionRate(info, 'grains', 'big'), 0);
  assert.equal(commissionRate(info, 'grains', 'other'), 8);
  assert.equal(commissionRate(info, 'grains', null), 8);
  assert.equal(commissionRate({ ...info, product: null }, 'grains', null), 5);
  assert.equal(commissionRate({ ...info, product: null }, 'fruit', null), 0);
  assert.equal(commissionRate({ ...info, product: null }, 'tubers', null), 10);
  assert.equal(commissionRate({ ...info, product: { rate: null, sizes: {} } }, 'grains', 'big'), 5);
  assert.equal(commissionRate({ ...info, product: null, normal: null }, 'tubers', null), 0);
});

test('an announced increase shows only where it changes something', () => {
  const planned: CommissionInfo = { ...info, product: null, upcoming: [
    { from: '2027-02-01T00:00:00.000Z', normal: 12, categories: { grains: 5, fruit: 0 }, product: null },
    { from: '2027-02-05T00:00:00.000Z', normal: 12, categories: { grains: 6, fruit: 0 }, product: null },
  ] };
  assert.deepEqual(nextCommission(planned, 'tubers', null), { from: '2027-02-01T00:00:00.000Z', rate: 12 });
  assert.deepEqual(nextCommission(planned, 'grains', null), { from: '2027-02-05T00:00:00.000Z', rate: 6 });
  assert.equal(nextCommission(planned, 'fruit', null), null);
  assert.equal(nextCommission(info, 'grains', null), null);
});

test('a price splits to the pesewa, and the two parts always make the price', () => {
  assert.deepEqual(split(120, 10), { commission: 12, receive: 108 });
  assert.deepEqual(split(0.05, 10), { commission: 0.01, receive: 0.04 });
  assert.deepEqual(split(19.99, 0), { commission: 0, receive: 19.99 });
  for (const price of [0.01, 3.33, 19.99, 85, 1249.95]) for (const rate of [0.5, 7.25, 12.5, 33.33, 50]) {
    const { commission, receive } = split(price, rate);
    assert.equal(Math.round((commission + receive) * 100), Math.round(price * 100));
  }
});

test('percentages read and show with their decimals', () => {
  assert.equal(percentText(7.5), '7.5%');
  assert.equal(percentText(10), '10%');
  assert.equal(taxLabel(0.125), 'Tax (12.5%)');
  assert.equal(taxLabel(0.07), 'Tax (7%)');
  assert.equal(taxLabel(undefined), 'Tax');
  assert.equal(readPercent('0', 50), 0);
  assert.equal(readPercent('7.25', 50), 7.25);
  for (const wrong of ['', ' ', 'abc', '-1', '50.01', '1.234']) assert.equal(readPercent(wrong, 50), null);
});
