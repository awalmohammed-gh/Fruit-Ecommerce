/**
 * Faults found by the system audit, step 2 (2026-12-24): checkout, orders and stock.
 *
 * - A customer who sent their own rider for GreenFarm's part of a shared delivery still had that part given to the
 *   GreenFarm rider, so their own rider could no longer collect it.
 * - One order that can't be saved stopped the automatic cancelling of every other unconfirmed order.
 *
 * The basket and checkout page faults of the same step are in the browser only (pages/OneCheckout.tsx, CartModal.tsx).
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { cancelUnconfirmedOrders } from '../services/orders.js';
import { browser } from './agent.js';
import { becomePartner, header } from './partners.js';

const login = { email: 'boss@greenfarm.test', password: 'Static-admin-pass' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: login, authLimit: 1000, marketplaceCheckout: true });
const boss = browser(app), rider = browser(app);
const listing = { description: 'Fresh from the farm', image: 'https://example.com/item.png', unit: '1kg', category: 'fruits-vegetables' };
let database: MongoMemoryReplSet | undefined;
let riderId: string, yam: string, tomato: string;
let people = 0;

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_audit_step_2'));
  await boss.post('/api/auth/admin/login').set(header).send(login).expect(200);
  yam = (await boss.post('/api/products').set(header).send({ ...listing, name: 'Yam', price: 100, stock: 50, isOrganic: false }).expect(201)).body.product._id;
  // Collected in GreenFarm's own region, so one rider brings both sellers' goods together.
  const accra = await Vendor.create({ name: 'Accra Fresh', slug: 'accra-fresh', status: 'approved',
    administration: { phone: '0201234567', address: '12 Market Road', city: 'Accra', region: 'Greater Accra', digitalAddress: 'GA-123-4567' } });
  tomato = String((await Product.create({ ...listing, vendorId: accra._id, name: 'Tomato', price: 10, stock: 40, publicationStatus: 'published', moderationStatus: 'approved' }))._id);
  riderId = await becomePartner(boss, rider, 'yaw@example.com', 'Yaw Rider');
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

/** A new customer who has just checked out one of each product. */
async function shopperWith(...products: string[]) {
  const agent = browser(app);
  await agent.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: `ama${++people}@example.com`, password: 'Fresh-pass-123' }).expect(201);
  const addressId = (await agent.post('/api/addresses').set(header)
    .send({ label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' }).expect(201)).body.addresses[0]._id;
  for (const productId of products) await agent.post('/api/cart').set(header).send({ productId, quantity: 1 }).expect(200);
  const { quote } = (await agent.get(`/api/checkout/quote?addressId=${addressId}`).expect(200)).body;
  const { checkout } = (await agent.post('/api/checkout/orders').set(header).set('Idempotency-Key', randomBytes(12).toString('hex'))
    .send({ addressId, deliveryInstructions: '', expectedTotal: quote.total }).expect(201)).body;
  return { agent, orders: await Order.find({ parentOrderId: checkout._id }).select('+deliveryOtp').sort({ _id: 1 }).lean() };
}
const confirm = (id: unknown) => boss.patch(`/api/admin/orders/${id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
const assign = (id: unknown) => boss.patch(`/api/admin/orders/${id}/partner`).set(header).send({ partnerId: riderId });

test("the customer's own rider keeps GreenFarm's part while the GreenFarm rider brings the rest", async () => {
  const { agent, orders } = await shopperWith(yam, tomato);
  const own = orders.find((order) => order.items[0]!.name === 'Yam')!;
  const other = orders.find((order) => order.items[0]!.name === 'Tomato')!;
  assert.ok(own.trip && own.trip.equals(other.trip!), 'the two parts travel together');
  await agent.put(`/api/orders/${own._id}/pickup`).set(header).send({ riderName: 'Kofi Friend', riderPhone: '0207654321' }).expect(200);

  // GreenFarm's part isn't confirmed yet: that must not hold up the part the GreenFarm rider brings.
  await confirm(other._id);
  await assign(other._id).expect(200);
  assert.equal((await Order.findById(other._id).lean())!.status, 'Assigned');
  assert.equal(await DeliveryAssignment.countDocuments({ order: own._id }), 0, "the customer's own rider is collecting this one");

  // At the door the rider asks for the part they bring, not for the one paid at the counter.
  const [delivery] = (await rider.get('/api/delivery/deliveries').expect(200)).body.deliveries;
  assert.equal(delivery.order.trip.due, other.total);
  assert.deepEqual(delivery.order.trip.parts.map((part: { _id: string }) => part._id), [String(other._id)]);

  // The own rider's code opens only the order they collect.
  await confirm(own._id);
  const code = (await agent.get(`/api/orders/${own._id}`).expect(200)).body.order.deliveryOtp;
  assert.notEqual(code, other.deliveryOtp, "a friend's code can't finish the GreenFarm rider's delivery");
  await boss.post(`/api/admin/orders/${own._id}/handover`).set(header).send({ code }).expect(200);
  assert.equal((await Order.findById(own._id).lean())!.status, 'Delivered');
  assert.equal((await Order.findById(other._id).lean())!.status, 'Assigned');
});

test('an order given back to GreenFarm is delivered on its own, even when the rest already left', async () => {
  const { agent, orders } = await shopperWith(yam, tomato);
  const own = orders.find((order) => order.items[0]!.name === 'Yam')!;
  const other = orders.find((order) => order.items[0]!.name === 'Tomato')!;
  await agent.put(`/api/orders/${own._id}/pickup`).set(header).send({ riderName: 'Kofi Friend', riderPhone: '0207654321' }).expect(200);
  await confirm(other._id);
  await assign(other._id).expect(200);
  await agent.delete(`/api/orders/${own._id}/pickup`).set(header).expect(200);

  // The rider who already has the rest can still finish it.
  const delivery = (await DeliveryAssignment.findOne({ order: other._id, active: true }).lean())!._id;
  for (const status of ['Accepted', 'Picked Up', 'On The Way'])
    await rider.patch(`/api/delivery/deliveries/${delivery}/status`).set(header).send({ status }).expect(200);
  await rider.post(`/api/delivery/deliveries/${delivery}/deliver`).set(header)
    .send({ itemsChecked: true, otp: other.deliveryOtp, payment: { method: 'cash' } }).expect(200);
  assert.equal((await Order.findById(other._id).lean())!.status, 'Delivered');

  await confirm(own._id);
  await assign(own._id).expect(200);
  const after = (await Order.findById(own._id).lean())!;
  assert.deepEqual([after.status, after.total, after.deliveryFee], ['Assigned', own.total, own.deliveryFee], 'the amounts never change');
});

test('one damaged order does not stop the others from being cancelled in time', async () => {
  const old = new Date(Date.now() - 48 * 3_600_000);
  const damaged = (await shopperWith(yam)).orders[0]!;
  const waiting = (await shopperWith(yam)).orders[0]!;
  await Order.collection.updateMany({ _id: { $in: [damaged._id, waiting._id] } }, { $set: { createdAt: old } });
  await Order.collection.updateOne({ _id: damaged._id }, { $unset: { shippingAddress: 1, customer: 1, subtotal: 1 } });
  const stock = (await Product.findById(yam).lean())!.stock;
  assert.equal(await cancelUnconfirmedOrders(), 1);
  assert.equal((await Order.findById(waiting._id).lean())!.status, 'Cancelled');
  assert.equal((await Product.findById(yam).lean())!.stock, stock + 1, 'its stock is back on sale');
});
