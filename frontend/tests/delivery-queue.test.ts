/**
 * The rider's Deliveries page: which deliveries a list holds, the search, the orders (utils/deliveryQueue.ts), and the
 * WhatsApp link to a customer (utils/links.ts).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PartnerDelivery } from '../src/frontApisRoute/delivery.ts';
import type { DeliveryStatus, TripSummary } from '../src/types/index.ts';
import { inQueue, itemCount, toCollect, viewFrom, type QueueOrder, type QueueView } from '../src/utils/deliveryQueue.ts';
import { whatsappLink } from '../src/utils/links.ts';

const delivery = (number: string, status: DeliveryStatus, at: string, total: number, name = 'Ama Owusu', extra: { isPaid?: boolean; due?: number } = {}): PartnerDelivery => ({
  _id: `d-${number}`, status, assignedAt: `2026-12-24T${at}:00.000Z`, completedAt: null, notes: '', failureReason: '', updatedAt: '', history: [],
  order: { _id: number, number, total, deliveryFee: 15, tax: 0, paymentMethod: 'cash', isPaid: extra.isPaid ?? false,
    items: [{ name: 'Yam', unit: '1kg', quantity: 2, price: 5 }, { name: 'Eggs', unit: '12 pieces', quantity: 1, price: 5 }], recipient: { name, phone: '0241234567' },
    address: { line1: '4 Oxford Street', line2: '', city: 'Accra', region: 'Greater Accra', digitalAddress: '', landmark: '' },
    trip: extra.due ? { number: 'T1', checkout: null, total: extra.due, due: extra.due, parts: [{}, {}] as TripSummary['parts'] } : null },
});
const run = [
  delivery('A1', 'Assigned', '08:00', 40, 'Kofi Mensah'),
  delivery('B2', 'Accepted', '10:00', 90),
  delivery('C3', 'On The Way', '09:00', 20, 'Efua Asante'),
  delivery('D4', 'Assigned', '11:00', 30, 'Kojo Appiah', { due: 100 }),
];
const numbers = (view: QueueView, search = '', order: QueueOrder = 'urgent') => inQueue(run, view, search, order).map(({ order: found }) => found?.number).join(' ');

test('each list holds its own deliveries: new ones to accept, accepted ones in progress, or every open one', () => {
  assert.equal(numbers(''), 'C3 B2 A1 D4', 'the one on the road first, new ones last and oldest first');
  assert.equal(numbers('to-accept'), 'A1 D4');
  assert.equal(numbers('in-progress'), 'C3 B2');
  assert.equal(viewFrom('to-accept'), 'to-accept');
  assert.equal(viewFrom('nonsense'), '');
  assert.equal(viewFrom(null), '');
});

test('the search finds an order ID with or without #, or a part of the customer\'s name', () => {
  assert.equal(numbers('', ' #c3 '), 'C3');
  assert.equal(numbers('', 'mensah'), 'A1');
  assert.equal(numbers('in-progress', 'mensah'), '', 'only within the list on screen');
});

test('the queue can start with the newest or the highest amount, and sorting leaves the original list alone', () => {
  const before = run.map(({ _id }) => _id).join();
  assert.equal(numbers('', '', 'newest'), 'D4 B2 C3 A1');
  assert.equal(numbers('', '', 'amount'), 'D4 B2 A1 C3', 'a trip counts what is due for all its parts');
  assert.equal(run.map(({ _id }) => _id).join(), before);
});

test('what to collect is nothing once paid, and items are counted by quantity', () => {
  assert.equal(toCollect(delivery('E5', 'On The Way', '12:00', 50, 'Ama', { isPaid: true })), 0);
  assert.equal(toCollect(run[3]!), 100);
  assert.equal(itemCount(run[0]!), 3);
});

test('a WhatsApp link has the number the way WhatsApp needs it, however it was typed', () => {
  for (const typed of ['0241234567', '024 123 4567', '+233 24 123 4567', '+233 (0)24 123 4567', '233241234567'])
    assert.equal(whatsappLink(typed), 'https://wa.me/233241234567', typed);
});
