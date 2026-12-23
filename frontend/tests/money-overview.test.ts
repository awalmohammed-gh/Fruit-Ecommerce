/** The Money overview charts (pages/admin/lib/moneyOverview.ts): the parts must add up to the server's own totals. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { FinanceOverview } from '../src/frontApisRoute/finance.ts';
import { earningParts, keptFromOrders, paymentParts, ringArcs, shareText, sumMoney } from '../src/pages/admin/lib/moneyOverview.ts';

/** The server's rule for income (backend/controllers/financeController.ts), written out to compare with. */
const serverIncome = (d: FinanceOverview) => sumMoney(d.ownGoods.sold, -d.ownGoods.refunded, d.commission.taken, -d.commission.returned,
  d.delivery.fees, -d.delivery.riders, -d.delivery.refunded, d.boosts.products.amount, d.boosts.stores.amount, d.brandAdverts.amount);

function figures(changes: Partial<FinanceOverview> = {}): FinanceOverview {
  const data = {
    days: 30, orders: 9, collected: 726.8, sellerGoods: 30, ownGoods: { sold: 493, refunded: 0 }, commission: { taken: 0, returned: 0 },
    delivery: { fees: 161, riders: 0, refunded: 0 }, tax: { on: false, collected: 42.8, refunded: 0 },
    boosts: { products: { amount: 60, count: 1 }, stores: { amount: 40, count: 1 } }, brandAdverts: { amount: 0, count: 0 },
    income: 0, refunds: { count: 0, total: 0 }, paidToSellers: { amount: 0, count: 0 },
    now: { cashWithRiders: 0, mobileMoneyToCheck: { amount: 0, count: 0 }, shortages: 0, sellers: { waiting: 0, holding: 0, ready: 30, corrections: 0, late: 0, sending: 0, total: 30 } },
    payoutsOpen: true, commissionStartsAt: null, commissionOn: false, ...changes,
  };
  return { ...data, income: serverIncome(data) };
}
const total = (parts: { amount: number }[]) => sumMoney(...parts.map((part) => part.amount));
const shares = (parts: { share: number }[]) => parts.map((part) => shareText(part.share));

test('the earnings add up to the income, and the payments to what customers paid', () => {
  const data = figures();
  assert.equal(data.income, 754);
  assert.equal(total(earningParts(data)), 754);
  assert.equal(total(paymentParts(data)), 726.8);
  assert.deepEqual(shares(earningParts(data)), ['65.4%', '0.0%', '21.4%', '13.3%', '0.0%']);
  assert.deepEqual(shares(paymentParts(data)), ['67.8%', '4.1%', '22.2%', '5.9%']);
});

test("riders' parts, refunds and percentages given back are taken off the source they belong to", () => {
  const data = figures({ ownGoods: { sold: 493, refunded: 20.1 }, commission: { taken: 12.35, returned: 2.05 }, delivery: { fees: 161, riders: 96.6, refunded: 5 } });
  assert.deepEqual(earningParts(data).map((part) => part.amount), [472.9, 10.3, 59.4, 100, 0]);
  assert.equal(total(earningParts(data)), data.income);
});

test('what GreenFarm keeps from orders leaves out boosts and adverts', () => {
  assert.equal(keptFromOrders(figures()), 654);
});

test('a source below zero keeps its amount but is not drawn', () => {
  const data = figures({ ownGoods: { sold: 0, refunded: 50 } });
  const parts = earningParts(data);
  assert.equal(parts[0].amount, -50);
  assert.equal(parts[0].share, 0);
  assert.equal(total(parts), data.income);
  assert.equal(ringArcs(parts).some((arc) => arc.tone === 'own'), false);
});

test('the ring is filled exactly once, and stays empty without money', () => {
  const arcs = ringArcs(earningParts(figures()));
  assert.deepEqual(arcs.map((arc) => arc.tone), ['own', 'delivery', 'boosts']);
  assert.equal(arcs[0].start, 0);
  assert.equal(arcs[1].start, arcs[0].length);
  assert.ok(Math.abs(arcs[2].start + arcs[2].length - 100) < 1e-9);
  const none = { amount: 0, count: 0 };
  assert.deepEqual(ringArcs(earningParts(figures({ ownGoods: { sold: 0, refunded: 0 }, delivery: { fees: 0, riders: 0, refunded: 0 }, boosts: { products: none, stores: none } }))), []);
});

test('a very small part does not look like nothing', () => {
  assert.equal(shareText(0.01), '<0.1%');
  assert.equal(shareText(0), '0.0%');
  assert.equal(shareText(100), '100.0%');
});
