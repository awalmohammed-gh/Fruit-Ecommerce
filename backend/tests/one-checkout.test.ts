/**
 * One checkout for several sellers (since 2026-12-22): the customer checks out once, every seller receives its own
 * order, and one rider collects the parts picked up in the same region and is paid once for all of them. Through HTTP
 * against a temporary in-memory replica set (real MongoDB transactions) and a fake Paystack.
 *
 * Covers: the quote (parts grouped by seller, deliveries grouped by pickup region, the route fee once for
 * each different product, a cancelled part taking only its own fees off, free delivery on the whole order, tax, the seller that can't sell now); placing
 * (one receipt, one order per seller, server prices, stock taken, the bought lines leaving the cart, the trip's shared
 * code, one notice and one email for the customer, each seller told only about its own order); replays and reused
 * keys; a changed total and a stock problem stopping everything and keeping the cart; pre-orders on a linked receipt;
 * the receipt page; GreenFarm assigning the trip (refused until every seller confirmed, then one rider for all);
 * the rider's steps (accept for all, pick up seller by seller, set off only with every part, one code check);
 * one cash payment, a typed mobile money ID (one reference per part) and one Paystack request paying every part; and
 * orders travelling alone working as before.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import CustomerOrder from '../models/CustomerOrder.js';
import DeliveryAssignment from '../models/DeliveryAssignment.js';
import MomoPayment from '../models/MomoPayment.js';
import Notification from '../models/Notification.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import { settlePayment } from '../services/paystack.js';
import { riderDay } from '../services/riderDay.js';
import type { OutgoingEmail } from '../services/smtp.js';
import { browser } from './agent.js';
import { becomePartner, header, paidCash, paidMomo, saveSettingsPage } from './partners.js';

// ---------- A fake Paystack: a charge waits for the customer, and verify answers what the test says ----------
const SECRET = `sk_test_${randomBytes(16).toString('hex')}`;
const transactions = new Map<string, { status: string; amount: number; currency: string; id: number }>();
const charges: { amount: number; reference: string; metadata: { orderNumbers?: string[] } }[] = [];
const fake: Server = createServer((req, res) => {
  const answer = (status: number, body: object) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.headers.authorization !== `Bearer ${SECRET}`) return answer(401, { status: false, message: 'Invalid key' });
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    if (req.method === 'POST' && req.url === '/charge') {
      const body = JSON.parse(raw);
      charges.push(body);
      transactions.set(body.reference, { status: 'ongoing', amount: body.amount, currency: body.currency, id: 5000 + charges.length });
      return answer(200, { status: true, message: 'Charge attempted', data: { reference: body.reference, status: 'pay_offline', display_text: 'Approve on your phone' } });
    }
    const verify = /^\/transaction\/verify\/(.+)$/.exec(req.url ?? '');
    if (req.method === 'GET' && verify) {
      const reference = decodeURIComponent(verify[1]!);
      const found = transactions.get(reference);
      if (!found) return answer(400, { status: false, message: 'Transaction reference not found' });
      return answer(200, { status: true, data: { ...found, reference, channel: 'mobile_money', paid_at: found.status === 'success' ? new Date().toISOString() : null } });
    }
    answer(404, { status: false, message: 'Not found' });
  });
});

const outbox: OutgoingEmail[] = [];
const adminLogin = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
let app: ReturnType<typeof createApp>;
type Agent = ReturnType<typeof browser>;
let admin: Agent;
const password = 'Test-password-123';
const address = { label: 'Home', fullName: 'Ama Owusu', phone: '0241234567', addressLine1: '4 Oxford Street', city: 'Accra', region: 'Greater Accra' };
const listing = { description: 'Fresh from the farm', image: 'https://example.com/item.png', unit: '1kg', category: 'fruits-vegetables' };
let database: MongoMemoryReplSet;
let accraId: mongoose.Types.ObjectId;
let lakeId: mongoose.Types.ObjectId;
let closedId: mongoose.Types.ObjectId;
let yam: string; // GreenFarm (collected in Greater Accra), 100 each
let tomato: string; // Accra Fresh (Greater Accra), 10 each
let avocado: string; // Lake Farm (Eastern), 20 each
let okra: string; // Closed Farm (suspended), 5 each
let riderA: Agent; let riderAId: string;
let people = 0;
const FEE = 15; // the default fee, for any route without its own rate

const newKey = () => `one-${randomBytes(8).toString('hex')}`;
const cents = (value: number) => Math.round(value * 100);
const stockOf = async (id: string) => (await Product.findById(id).select('stock').lean())?.stock;
async function sellerListing(vendorId: mongoose.Types.ObjectId, name: string, price: number, stock: number) {
  return String((await Product.create({ ...listing, vendorId, name, price, stock, publicationStatus: 'published', moderationStatus: 'approved' }))._id);
}
async function customer(name = 'Ama Owusu') {
  const agent = browser(app);
  const mail = `one.customer${++people}@example.com`;
  const id = (await agent.post('/api/auth/register').set(header).send({ fullName: name, email: mail, password }).expect(201)).body.user._id as string;
  const home = (await agent.post('/api/addresses').set(header).send({ ...address, fullName: name }).expect(201)).body.addresses[0]._id as string;
  return { agent, id, home, mail };
}
type Customer = Awaited<ReturnType<typeof customer>>;
const add = (who: Customer, productId: string, quantity: number, variantId?: string) =>
  who.agent.post('/api/cart').set(header).send({ productId, quantity, ...(variantId && { variantId }) }).expect(200);
const quote = async (who: Customer) => (await who.agent.get(`/api/checkout/quote?addressId=${who.home}`).expect(200)).body.quote;
async function placeAll(who: Customer, { key = newKey(), expectedTotal, extra = {} }: { key?: string | null; expectedTotal?: number; extra?: object } = {}) {
  const shown = await quote(who);
  const call = who.agent.post('/api/checkout/orders').set(header);
  if (key) call.set('Idempotency-Key', key);
  return call.send({ addressId: who.home, deliveryInstructions: '', expectedTotal: expectedTotal ?? shown.total,
    ...(shown.terms && { expectedTerms: shown.terms, acceptedTerms: true }), ...extra });
}
const cartIds = async (who: Customer) => (await who.agent.get('/api/cart').expect(200)).body.items.map((item: { product: { _id: string } }) => item.product._id).sort();
async function emails(count: number) {
  const until = Date.now() + 3000;
  while (outbox.length < count && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 20));
}
/** A seller's team member allowed to work its orders. */
async function sellerStaff(vendorId: mongoose.Types.ObjectId) {
  const member = await customer('Seller Staff');
  await admin.put(`/api/admin/vendors/${vendorId}/members/${member.id}`).set(header).send({ active: true, role: 'manager', permissions: ['orders:read', 'orders:write'] }).expect(200);
  return member;
}
/** Confirms an order as its seller would (GreenFarm's own orders by the admin). */
async function confirm(order: { _id: mongoose.Types.ObjectId; vendorId?: mongoose.Types.ObjectId | null }, staff: Map<string, Customer>) {
  const id = String(order._id);
  const member = staff.get(String(order.vendorId));
  if (member) {
    const slug = (await Vendor.findById(order.vendorId).select('slug').lean())!.slug;
    await member.agent.patch(`/api/vendors/${slug}/orders/${id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  } else await admin.patch(`/api/admin/orders/${id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
}
const deliveryOf = async (orderId: mongoose.Types.ObjectId) => String((await DeliveryAssignment.findOne({ order: orderId, active: true }).lean())!._id);
const step = (rider: Agent, delivery: string, status: string) => rider.patch(`/api/delivery/deliveries/${delivery}/status`).set(header).send({ status });

before(async () => {
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve));
  app = createApp({
    jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: adminLogin, verifySignUps: false,
    origins: ['https://shop.greenfarm.test'], marketplaceCheckout: true,
    email: { from: 'GreenFarm <orders@greenfarm.test>', transport: { name: 'memory', send: async (message: OutgoingEmail) => { outbox.push(message); } } },
    paystack: { secretKey: SECRET, apiUrl: `http://127.0.0.1:${(fake.address() as AddressInfo).port}` },
  });
  admin = browser(app);
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_one_checkout'));
  await admin.post('/api/auth/admin/login').set(header).send(adminLogin).expect(200);
  await saveSettingsPage(admin, 'delivery/settings', { feeEnabled: true, deliveryFee: FEE, freeDeliveryEnabled: true, freeDeliveryOver: 1000 }).expect(200);
  yam = (await admin.post('/api/products').set(header).send({ ...listing, name: 'Yam', price: 100, stock: 50, isOrganic: false }).expect(201)).body.product._id;
  const administration = (city: string, region: string) => ({ phone: '0201234567', address: '12 Market Road', city, region, digitalAddress: 'GA-123-4567' });
  accraId = (await Vendor.create({ name: 'Accra Fresh', slug: 'accra-fresh', status: 'approved', administration: administration('Accra', 'Greater Accra') }))._id;
  lakeId = (await Vendor.create({ name: 'Lake Farm', slug: 'lake-farm', status: 'approved', administration: administration('Koforidua', 'Eastern') }))._id;
  closedId = (await Vendor.create({ name: 'Closed Farm', slug: 'closed-farm', status: 'approved' }))._id;
  tomato = await sellerListing(accraId, 'Tomato', 10, 40);
  avocado = await sellerListing(lakeId, 'Avocado', 20, 40);
  okra = await sellerListing(closedId, 'Okra', 5, 40);
  riderA = browser(app);
  riderAId = await becomePartner(admin, riderA, 'one.rider@example.com', 'Yaw Rider');
});
after(async () => { await mongoose.disconnect(); await database?.stop(); await new Promise((resolve) => fake.close(resolve)); });

test('the quote groups the cart by seller, shares one delivery per pickup region and charges each product its delivery fee', async () => {
  const ama = await customer();
  await add(ama, yam, 1);
  await add(ama, tomato, 2);
  await add(ama, avocado, 1);
  const shown = await quote(ama);
  assert.deepEqual(shown.problems, []);
  assert.deepEqual(shown.parts.map((part: { seller: { name: string } }) => part.seller.name).sort(), ['Accra Fresh', 'GreenFarm', 'Lake Farm']);
  const together = shown.deliveries.find((delivery: { together: boolean }) => delivery.together);
  assert.deepEqual(together.sellers.sort(), ['Accra Fresh', 'GreenFarm'], 'both collected in Greater Accra: one rider');
  assert.equal(shown.deliveries.length, 2, 'Lake Farm (Eastern) travels on its own');
  const fees = Object.fromEntries(shown.parts.map((part: { seller: { name: string }; deliveryFee: number }) => [part.seller.name, part.deliveryFee]));
  assert.deepEqual(fees, { GreenFarm: FEE, 'Accra Fresh': FEE, 'Lake Farm': FEE }, 'one product each: one fee each, however many of it');
  for (const part of shown.parts) assert.equal(cents(part.total), cents(part.subtotal) + cents(part.deliveryFee) + cents(part.tax));
  assert.equal(cents(shown.total), shown.parts.reduce((sum: number, part: { total: number }) => sum + cents(part.total), 0), 'the total is every part added up');
  assert.equal(shown.paymentMethod, 'cash');
});

test('each different product carries one delivery fee, and a cancelled part takes only its own fees off', async () => {
  const cassava = (await admin.post('/api/products').set(header).send({ ...listing, name: 'Cassava', price: 30, stock: 50, isOrganic: false }).expect(201)).body.product._id;
  const esi = await customer('Esi Appiah');
  await add(esi, yam, 5);
  await add(esi, cassava, 1);
  await add(esi, tomato, 2);
  const shown = await quote(esi);
  assert.deepEqual(Object.fromEntries(shown.parts.map((part: { seller: { name: string }; deliveryFee: number }) => [part.seller.name, part.deliveryFee])), { GreenFarm: 2 * FEE, 'Accra Fresh': FEE }, '5 yams are one product');
  assert.deepEqual([shown.now.deliveryFee, shown.deliveries.length, shown.deliveries[0].fee], [3 * FEE, 1, 3 * FEE], 'one rider, three products');
  const basket = (await esi.agent.get('/api/cart').expect(200)).body.totals;
  assert.equal(basket.deliveryFee, 3 * FEE, 'the cart estimates the same');
  const placed = await placeAll(esi);
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  assert.equal(cents(placed.body.checkout.total), cents(shown.total));
  const orders = await Order.find({ parentOrderId: placed.body.checkout._id }).lean();
  const [green, accra] = ['GreenFarm', 'Accra Fresh'].map((name) => orders.find((order) => order.vendorSnapshot?.name === name)!);
  assert.deepEqual([green!.deliveryFee, accra!.deliveryFee], [2 * FEE, FEE], 'each order keeps its own products\' fees');
  // GreenFarm's part is cancelled: the customer pays only for what still comes, with that product's fee.
  await esi.agent.post(`/api/orders/${green!._id}/cancel`).set(header).send({}).expect(200);
  const receipt = (await esi.agent.get(`/api/orders/checkouts/${placed.body.checkout._id}`).expect(200)).body.checkout;
  const [trip] = receipt.deliveries;
  assert.equal(cents(trip.due), cents(accra!.total), JSON.stringify(trip));
  assert.equal(cents(accra!.total), cents(accra!.subtotal) + cents(FEE) + cents(accra!.tax));
});

test("free delivery is worked on the whole order, and a seller that can't sell now is named without stopping the rest", async () => {
  const kofi = await customer('Kofi Mensah');
  await add(kofi, yam, 10);
  await add(kofi, tomato, 1);
  const shown = await quote(kofi);
  assert.deepEqual(shown.parts.map((part: { deliveryFee: number }) => part.deliveryFee), [0, 0], 'GH₵1,010 of goods together: free');
  await add(kofi, okra, 1);
  await Vendor.updateOne({ _id: closedId }, { status: 'suspended' });
  const after = await quote(kofi);
  assert.equal(after.parts.some((part: { seller: { name: string } }) => part.seller.name === 'Closed Farm'), false);
  assert.deepEqual(after.problems.map((problem: { productId: string; reason: string }) => [problem.productId, problem.reason]), [[okra, 'unavailable']]);
  const stopped = await placeAll(kofi);
  assert.equal(stopped.status, 409, 'nothing is placed until the customer takes it out of the cart');
  assert.equal(await Order.countDocuments({ user: kofi.id }), 0);
  await Vendor.updateOne({ _id: closedId }, { status: 'approved' });
});

test('one checkout places one order per seller, takes the stock, empties the cart and shares one code per trip', async () => {
  const ama = await customer();
  const staff = new Map([[String(accraId), await sellerStaff(accraId)], [String(lakeId), await sellerStaff(lakeId)]]);
  await add(ama, yam, 1);
  await add(ama, tomato, 2);
  await add(ama, avocado, 1);
  const before = { yam: await stockOf(yam), tomato: await stockOf(tomato), avocado: await stockOf(avocado) };
  const shown = await quote(ama);
  outbox.length = 0;
  const key = newKey();
  const placed = await placeAll(ama, { key, extra: { items: [{ productId: yam, quantity: 1, price: 1 }], vendorId: String(lakeId), total: 1 } });
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  const { checkout } = placed.body;
  assert.equal(cents(checkout.total), cents(shown.total), 'server prices; the price, vendor and total sent are ignored');
  const orders = await Order.find({ parentOrderId: checkout._id }).select('+deliveryOtp').sort({ _id: 1 });
  assert.equal(orders.length, 3);
  assert.deepEqual(orders.map((order) => order.items.length), [1, 1, 1], 'each seller gets only its own lines');
  const bySeller = new Map(orders.map((order) => [order.vendorSnapshot?.name, order]));
  const [green, accra, lake] = [bySeller.get('GreenFarm')!, bySeller.get('Accra Fresh')!, bySeller.get('Lake Farm')!];
  assert.ok(green.trip && accra.trip?.equals(green.trip), 'GreenFarm and Accra Fresh travel together');
  assert.equal(green.deliveryOtp, accra.deliveryOtp, 'one code for the trip');
  assert.equal(lake.trip, undefined, 'Lake Farm travels alone');
  assert.deepEqual([await stockOf(yam), await stockOf(tomato), await stockOf(avocado)], [before.yam! - 1, before.tomato! - 2, before.avocado! - 1]);
  assert.deepEqual(await cartIds(ama), []);
  // The customer: one notice for the checkout and one email; each seller about its own order only.
  const notices = await Notification.find({ recipient: ama.id, recipientAccount: 'customer' }).lean();
  assert.deepEqual(notices.map((notice) => notice.link), [`/my-orders/checkout/${checkout._id}`]);
  await emails(1);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(outbox.filter((mail) => mail.to === ama.mail).length, 1, 'one order email for the whole checkout');
  for (const [order, other] of [[accra, lake], [lake, accra]] as const) {
    const seller = await Notification.find({ type: 'vendor-order', link: new RegExp(String(order._id)) }).lean();
    assert.ok(seller.length >= 1, `${order.vendorSnapshot?.name} is told about its order`);
    assert.equal(seller.some((notice) => notice.link?.includes(String(other._id))), false);
  }
  const lakeStaff = staff.get(String(lakeId))!;
  const list = (await lakeStaff.agent.get('/api/vendors/lake-farm/history').expect(200)).body.orders;
  assert.deepEqual(list.map((entry: { _id: string }) => entry._id), [String(lake._id)], 'a seller sees only its own part');

  // The same checkout sent again gets the same receipt; the key with a different request is refused.
  const again = await ama.agent.post('/api/checkout/orders').set(header).set('Idempotency-Key', key).send({ addressId: ama.home, deliveryInstructions: '', expectedTotal: shown.total });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal(again.body.checkout._id, checkout._id);
  assert.equal(await Order.countDocuments({ user: ama.id }), 3);
  const reused = await ama.agent.post('/api/checkout/orders').set(header).set('Idempotency-Key', key).send({ addressId: ama.home, deliveryInstructions: 'Gate', expectedTotal: shown.total });
  assert.equal(reused.status, 422);

  // The receipt page: every part, grouped by delivery.
  const receipt = (await ama.agent.get(`/api/orders/checkouts/${checkout._id}`).expect(200)).body;
  assert.equal(receipt.checkout.orders.length, 3);
  assert.deepEqual(receipt.checkout.deliveries.map((delivery: { together: boolean; orders: unknown[] }) => [delivery.together, delivery.orders.length]).sort(), [[false, 1], [true, 2]]);
  assert.equal(receipt.preorder, null);
  await (await customer('Someone Else')).agent.get(`/api/orders/checkouts/${checkout._id}`).expect(404);

  // ---------- The trip: one rider for both parts, once both sellers confirmed ----------
  await confirm(green, staff);
  const refused = await admin.patch(`/api/admin/orders/${green._id}/partner`).set(header).send({ partnerId: riderAId });
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /Accra Fresh hasn't confirmed/);
  assert.equal(await DeliveryAssignment.countDocuments({ order: green._id }), 0, 'nothing is assigned until every seller confirmed');
  await confirm(accra, staff);
  await admin.patch(`/api/admin/orders/${green._id}/partner`).set(header).send({ partnerId: riderAId }).expect(200);
  const assigned = await Order.find({ trip: green.trip }).lean();
  assert.deepEqual(assigned.map((order) => [order.status, String(order.deliveryPartner)]), [['Assigned', riderAId], ['Assigned', riderAId]]);
  const customerNotices = await Notification.countDocuments({ recipient: ama.id, recipientAccount: 'customer', title: /rider|assigned/i });
  assert.ok(customerNotices <= 1, 'the customer hears once for the trip');
  const { deliveries } = (await riderA.get('/api/delivery/deliveries').expect(200)).body;
  const tripped = deliveries.filter((delivery: { order: { trip?: unknown } }) => delivery.order.trip);
  assert.equal(tripped.length, 2);
  assert.equal(tripped[0].order.trip.parts.length, 2);
  assert.equal(cents(tripped[0].order.trip.due), cents(green.total) + cents(accra.total));

  const greenDelivery = await deliveryOf(green._id);
  const accraDelivery = await deliveryOf(accra._id);
  await step(riderA, greenDelivery, 'Accepted').expect(200);
  assert.equal((await DeliveryAssignment.findById(accraDelivery).lean())!.status, 'Accepted', 'accepting takes the whole trip');
  await step(riderA, greenDelivery, 'Picked Up').expect(200);
  assert.equal((await DeliveryAssignment.findById(accraDelivery).lean())!.status, 'Accepted', 'each seller\'s pickup is confirmed on its own');
  const early = await step(riderA, greenDelivery, 'On The Way');
  assert.equal(early.status, 409);
  assert.match(early.body.message, /Accra Fresh/);
  await step(riderA, accraDelivery, 'Picked Up').expect(200);
  await step(riderA, accraDelivery, 'On The Way').expect(200);
  assert.equal((await DeliveryAssignment.findById(greenDelivery).lean())!.status, 'On The Way', 'setting off takes every part');

  // One code check, then one cash payment for both parts.
  await riderA.post(`/api/delivery/deliveries/${accraDelivery}/code`).set(header).send({ itemsChecked: true, otp: '000000' === green.deliveryOtp ? '111111' : '000000' }).expect(400);
  await riderA.post(`/api/delivery/deliveries/${accraDelivery}/code`).set(header).send({ itemsChecked: true, otp: green.deliveryOtp }).expect(200);
  assert.ok((await DeliveryAssignment.findById(greenDelivery).lean())!.codeCheckedAt, 'the code counts for the whole trip');
  const done = await riderA.post(`/api/delivery/deliveries/${greenDelivery}/deliver`).set(header).send(paidCash);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const paid = await Order.find({ trip: green.trip }).sort({ _id: 1 }).lean();
  assert.deepEqual(paid.map((order) => [order.status, order.isPaid, order.payment?.method]), [['Delivered', true, 'cash'], ['Delivered', true, 'cash']]);
  assert.deepEqual(paid.map((order) => cents(order.payment!.amount)), paid.map((order) => cents(order.total)), 'each part records its own amount');
  const receipts = await Notification.find({ recipient: ama.id, recipientAccount: 'customer', type: 'payment' }).lean();
  assert.equal(receipts.length, 1, 'one payment notice for the trip');
  assert.match(receipts[0]!.message, new RegExp(`GH₵${((cents(green.total) + cents(accra.total)) / 100).toFixed(2)}`));
  // On the rider's dashboard it is one stop with one amount, and no customer details.
  const { day } = (await riderA.get('/api/delivery/summary').expect(200)).body.summary;
  assert.deepEqual([day.delivered, day.failed, day.finished.length], [1, 0, 1]);
  assert.deepEqual([day.finished[0].numbers, cents(day.finished[0].amount), day.finished[0].method], [[green.number, accra.number].sort(), cents(green.total) + cents(accra.total), 'cash']);
  assert.deepEqual(Object.keys(day.finished[0]).sort(), ['_id', 'amount', 'completedAt', 'method', 'numbers', 'status']);
  // Two tries at the same door are two stops; declined deliveries and other days aren't part of the day.
  const other = new mongoose.Types.ObjectId(), start = new Date('2026-05-04T00:00:00Z'), end = new Date('2026-05-05T00:00:00Z');
  const at = (hour: number) => new Date(start.getTime() + hour * 3_600_000);
  const row = (order: { _id: mongoose.Types.ObjectId }, status: 'Delivered' | 'Failed Delivery' | 'Declined', hour: number) => ({ order: order._id, deliveryPartner: other, assignedBy: 'test', active: false, status, completedAt: at(hour) });
  const made = await DeliveryAssignment.create([row(green, 'Failed Delivery', 9), row(accra, 'Failed Delivery', 9), row(green, 'Failed Delivery', 11), row(accra, 'Failed Delivery', 11),
    row(green, 'Delivered', 15), row(accra, 'Delivered', 15), row(lake, 'Declined', 16), row(lake, 'Delivered', 24), row(lake, 'Delivered', -1)]);
  const counted = await riderDay(other, start, end);
  assert.deepEqual([counted.delivered, counted.failed], [1, 2]);
  assert.deepEqual(counted.finished.map((stop) => [stop.status, stop.numbers.length, cents(stop.amount)]), [['Delivered', 2, cents(green.total) + cents(accra.total)], ['Failed Delivery', 2, 0], ['Failed Delivery', 2, 0]]);
  await DeliveryAssignment.deleteMany({ _id: { $in: made.map(({ _id }) => _id) } });
  // Lake Farm's order still travels on its own, exactly as before.
  assert.equal((await Order.findById(lake._id).lean())!.status, 'Order Placed');
});

test('a changed total or a stock problem stops the whole checkout and keeps the cart', async () => {
  const efua = await customer('Efua Boateng');
  await add(efua, yam, 1);
  await add(efua, avocado, 1);
  const changed = await placeAll(efua, { expectedTotal: 1 });
  assert.equal(changed.status, 409);
  assert.equal(changed.body.code, 'total_changed');
  assert.equal(await Order.countDocuments({ user: efua.id }), 0);
  await Product.updateOne({ _id: avocado }, { stock: 0 });
  const short = await placeAll(efua);
  assert.equal(short.status, 409);
  assert.equal(await Order.countDocuments({ user: efua.id }), 0);
  assert.equal(await CustomerOrder.countDocuments({ user: efua.id }), 0);
  assert.deepEqual(await cartIds(efua), [yam, avocado].sort());
  await Product.updateOne({ _id: avocado }, { stock: 40 });
  await efua.agent.post('/api/checkout/orders').set(header).send({ addressId: efua.home, expectedTotal: 0 }).expect(400);
});

test('a typed mobile money ID pays every part of the trip, one reference each', async () => {
  await saveSettingsPage(admin, 'delivery/payment-settings', { cashLimit: 5000, momoNetwork: 'mtn', momoNumber: '0244000111', momoName: 'GreenFarm Ltd' }).expect(200);
  const yaa = await customer('Yaa Asantewaa');
  const staff = new Map([[String(accraId), await sellerStaff(accraId)]]);
  await add(yaa, yam, 1);
  await add(yaa, tomato, 1);
  const placed = await placeAll(yaa);
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  const orders = await Order.find({ parentOrderId: placed.body.checkout._id }).select('+deliveryOtp').sort({ _id: 1 });
  for (const order of orders) await confirm(order, staff);
  await admin.patch(`/api/admin/orders/${orders[1]!._id}/partner`).set(header).send({ partnerId: riderAId }).expect(200);
  const [first, second] = [await deliveryOf(orders[0]!._id), await deliveryOf(orders[1]!._id)];
  await step(riderA, first, 'Accepted').expect(200);
  await step(riderA, first, 'Picked Up').expect(200);
  await step(riderA, second, 'Picked Up').expect(200);
  await step(riderA, second, 'On The Way').expect(200);
  await riderA.post(`/api/delivery/deliveries/${first}/code`).set(header).send({ itemsChecked: true, otp: orders[0]!.deliveryOtp }).expect(200);
  const typed = await riderA.post(`/api/delivery/deliveries/${second}/deliver`).set(header).send(paidMomo('TX12345678'));
  assert.equal(typed.status, 200, JSON.stringify(typed.body));
  const paid = await Order.find({ trip: orders[0]!.trip! }).sort({ _id: 1 }).lean();
  assert.deepEqual(paid.map((order) => [order.status, order.payment?.method, order.payment?.reference, order.payment?.check?.state]),
    [['Delivered', 'mobile-money', 'TX12345678', 'pending'], ['Delivered', 'mobile-money', 'TX12345678-2', 'pending']]);
});

test('one Paystack request asks for every part of the trip and pays them all once approved', async () => {
  const abena = await customer('Abena Ofori');
  const staff = new Map([[String(accraId), await sellerStaff(accraId)]]);
  await add(abena, yam, 2);
  await add(abena, tomato, 3);
  const placed = await placeAll(abena);
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  const orders = await Order.find({ parentOrderId: placed.body.checkout._id }).select('+deliveryOtp').sort({ _id: 1 });
  for (const order of orders) await confirm(order, staff);
  await admin.patch(`/api/admin/orders/${orders[0]!._id}/partner`).set(header).send({ partnerId: riderAId }).expect(200);
  const [first, second] = [await deliveryOf(orders[0]!._id), await deliveryOf(orders[1]!._id)];
  await step(riderA, first, 'Accepted').expect(200);
  await step(riderA, first, 'Picked Up').expect(200);
  await step(riderA, second, 'Picked Up').expect(200);
  await step(riderA, first, 'On The Way').expect(200);
  const tooSoon = await riderA.post(`/api/delivery/deliveries/${second}/momo`).set(header).send({ phone: '024 123 4567', network: 'mtn' });
  assert.equal(tooSoon.status, 409, 'the code comes first');
  await riderA.post(`/api/delivery/deliveries/${second}/code`).set(header).send({ itemsChecked: true, otp: orders[0]!.deliveryOtp }).expect(200);
  const asked = await riderA.post(`/api/delivery/deliveries/${second}/momo`).set(header).send({ phone: '024 123 4567', network: 'mtn' });
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  const charge = charges.at(-1)!;
  assert.equal(charge.amount, cents(orders[0]!.total) + cents(orders[1]!.total), 'one request for the whole trip');
  assert.deepEqual(charge.metadata.orderNumbers, orders.map((order) => String(order.number)));
  // Waiting: neither part takes cash, and a second request is refused.
  assert.equal((await riderA.post(`/api/delivery/deliveries/${first}/deliver`).set(header).send(paidCash)).status, 409);
  assert.equal((await riderA.post(`/api/delivery/deliveries/${first}/momo`).set(header).send({ phone: '024 123 4567', network: 'mtn' })).status, 409);
  const { deliveries } = (await riderA.get('/api/delivery/deliveries').expect(200)).body;
  const open = deliveries.filter((delivery: { _id: string }) => [first, second].includes(delivery._id));
  assert.deepEqual(open.map((delivery: { order: { momoPending: boolean } }) => delivery.order.momoPending), [true, true], "both parts show the request waiting");
  // The customer approves: every part is paid, with its own amount, and delivered.
  transactions.set(charge.reference, { ...transactions.get(charge.reference)!, status: 'success' });
  assert.equal(await settlePayment(charge.reference), 'paid');
  const paid = await Order.find({ trip: orders[0]!.trip! }).sort({ _id: 1 }).lean();
  assert.deepEqual(paid.map((order) => [order.status, order.isPaid, order.payment?.provider, order.payment?.reference]),
    [['Delivered', true, 'paystack', charge.reference], ['Delivered', true, 'paystack', `${charge.reference}-2`]]);
  assert.deepEqual(paid.map((order) => cents(order.payment!.amount)), paid.map((order) => cents(order.total)));
  assert.equal((await MomoPayment.findOne({ reference: charge.reference }).lean())!.state, 'paid');
  assert.equal(await settlePayment(charge.reference), 'paid', 'checking again changes nothing');
  assert.equal(await Notification.countDocuments({ recipient: abena.id, recipientAccount: 'customer', type: 'payment', title: 'Payment confirmed' }), 1);
});

test('pre-ordered items go on a linked receipt in the same checkout', async () => {
  const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const made = await admin.post('/api/products').set(header).send({ description: 'Long grain', category: 'grains', image: 'https://example.com/rice.webp', name: 'New Rice',
    variants: [{ sellingUnit: 'bag', packageQuantity: 5, measurementUnit: 'kg', price: 50, stock: 0, availability: 'pre-order',
      preorder: { expectedFrom: day(20), closesAt: day(10), limit: 10, perCustomer: 5 } }] });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  await Product.updateOne({ _id: made.body.product._id }, { $set: { publicationStatus: 'published', moderationStatus: 'approved' } });
  const kwame = await customer('Kwame Owusu');
  await add(kwame, made.body.product._id, 1, made.body.product.variants[0]._id);
  await add(kwame, tomato, 1);
  const shown = await quote(kwame);
  assert.ok(shown.terms, 'the pre-order dates must be accepted');
  const refused = await kwame.agent.post('/api/checkout/orders').set(header).set('Idempotency-Key', newKey()).send({ addressId: kwame.home, expectedTotal: shown.total });
  assert.equal(refused.status, 409);
  const placed = await placeAll(kwame);
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  assert.ok(placed.body.now && placed.body.preorder, 'two linked receipts');
  assert.equal(placed.body.preorder.orders[0].status, 'Pre-ordered');
  assert.equal(placed.body.now.orders[0].status, 'Order Placed');
  assert.equal(cents(placed.body.now.total) + cents(placed.body.preorder.total), cents(shown.total));
});
