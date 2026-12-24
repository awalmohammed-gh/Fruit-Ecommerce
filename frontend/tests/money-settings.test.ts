/** The rules behind the Tax & money settings form (pages/admin/lib/moneySettings.ts). */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { FinanceSettings } from '../src/frontApisRoute/finance.ts';
import { formOf, readForm, shareFee } from '../src/pages/admin/lib/moneySettings.ts';

const saved: FinanceSettings = {
  version: 3, taxEnabled: false, taxRate: 9.91, riderShare: 0, commissionStartsAt: '2026-12-31T00:00:00.000Z', payoutsOpen: true, paystackPayouts: false, holdDays: 2,
  commissionOn: false, noticeDays: 7, earliestStart: '2027-01-01', updatedBy: null, updatedAt: null, paystack: { ready: false, test: false }, history: [],
};
const read = (change: Partial<ReturnType<typeof formOf>> = {}) => readForm({ ...formOf(saved), ...change }, saved);

test('an untouched form has nothing to save, and sends back exactly what was saved', () => {
  const { changed, rules } = read();
  assert.equal(changed, false);
  assert.deepEqual(rules, { taxEnabled: false, taxRate: 9.91, riderShare: 0, commissionStartsAt: '2026-12-31', payoutsOpen: true, paystackPayouts: false, holdDays: 2 });
});

test('every field counts as a change, and a wrong one stops the save', () => {
  for (const change of [{ taxEnabled: true }, { tax: '10' }, { rider: '60' }, { percentages: false }, { payoutsOpen: false }, { paystackPayouts: true }, { hold: '0' }]) {
    const { changed, rules } = read(change);
    assert.deepEqual([changed, rules !== null], [true, true], JSON.stringify(change));
  }
  for (const change of [{ tax: '50.01' }, { tax: '' }, { tax: '1.234' }, { rider: '101' }, { rider: '-1' }, { hold: '61' }, { hold: '1.5' }, { hold: '' }, { start: '' }])
    assert.equal(read(change).rules, null, JSON.stringify(change));
});

test("a new first day gives sellers their notice; the saved one stays even when it is nearer", () => {
  assert.equal(read().startWrong, false);
  assert.deepEqual([read({ start: '2026-12-30' }).startWrong, read({ start: '2027-01-01' }).startWrong], [true, false]);
  assert.equal(read({ percentages: false }).rules!.commissionStartsAt, null);
  assert.equal(read({ percentages: false }).newStart, true);
});

test('the rider and GreenFarm always share the whole fee', () => {
  assert.deepEqual(shareFee(20, 0), { rider: 0, greenfarm: 20 });
  assert.deepEqual(shareFee(20, 33.33), { rider: 6.67, greenfarm: 13.33 });
  for (let share = 0; share <= 100; share += 0.37) { const { rider, greenfarm } = shareFee(20, share); assert.equal(Math.round((rider + greenfarm) * 100), 2000); }
});
