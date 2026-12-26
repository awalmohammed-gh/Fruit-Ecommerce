/**
 * Exercises the marketplace model contracts (Phase 3) and public discovery (Phases 7 and 8) through HTTP and
 * transaction-backed writes in a temporary in-memory replica set. The fixtures cover separate seller, staff and
 * customer relationships. Discovery tests assert that public responses carry only allowlisted fields, that hidden
 * sellers and unpublished or unmoderated listings never appear, and that one seller's data never shows on another's.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import CustomerOrder from '../models/CustomerOrder.js';
import Category from '../models/Category.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import VendorMembership from '../models/VendorMembership.js';
import { quoteCart } from '../services/orders.js';
import { browser } from './agent.js';

const login = { email: 'platform@example.test', password: 'Admin-phase3-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: login });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const owner = browser(app);
const staff = browser(app);
const shopper = browser(app);
const visitor = browser(app);
let db: MongoMemoryReplSet | undefined;
let ownerId: string;
let staffId: string;
let shopperId: string;
let sellerId: string;
let otherId: string;
const workspace = '/api/vendors/lake-farm';
const fields = { name: 'Avocados', description: 'Fresh fruit', price: 20, stock: 8, image: 'https://example.test/avocados.webp', category: 'fruit', unit: 'kg' };

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(db.getUri('greenfarm_marketplace_models'));
  // Seller listings must use an existing global category (Phase 10).
  await Category.create({ name: 'Fruit', slug: 'fruit' });
  await admin.post('/api/auth/admin/login').set(header).send(login).expect(200);
  async function register(agent: typeof owner, name: string) {
    const { body } = await agent.post('/api/auth/register').set(header)
      .send({ fullName: `${name} Account`, email: `${name}@example.test`, password: 'Test-phase3-123' }).expect(201);
    return body.user._id as string;
  }
  ownerId = await register(owner, 'Owner');
  staffId = await register(staff, 'Staff');
  shopperId = await register(shopper, 'Shopper');
  const vendor = await admin.post('/api/admin/vendors').set(header).send({
    businessName: 'Lake Farm Produce', slug: 'lake-farm', ownerId, description: 'Fresh seasonal produce',
    businessEmail: 'vendor-private@example.test', businessPhone: '+233 20 555 0100', whatsapp: '+233 20 555 0101',
    logo: 'https://example.test/logo.webp', coverImage: 'https://example.test/cover.webp', location: 'Accra, Greater Accra',
    businessCategory: 'Groceries', registrationNumber: 'REG-SECRET', registrationCountry: 'GH',
  }).expect(201);
  sellerId = vendor.body.vendor._id;
  otherId = (await admin.post('/api/admin/vendors').set(header)
    .send({ name: 'Hill Farm Produce', slug: 'hill-farm', ownerId }).expect(201)).body.vendor._id;
});

after(async () => { await mongoose.disconnect(); await db?.stop(); });

test('public profiles exclude private verification and ownership data', async () => {
  await visitor.get(`${workspace}/profile`).expect(404);
  await admin.patch(`/api/admin/vendors/${sellerId}/status`).set(header)
    .send({ status: 'approved', verificationStatus: 'verified' }).expect(200);
  const { body } = await visitor.get(`${workspace}/profile`).expect(200);
  // The exact allowlist: anything added to the public profile must be added here deliberately.
  const { joinedAt, ...profile } = body.vendor;
  assert.ok(!Number.isNaN(Date.parse(joinedAt)));
  assert.deepEqual(profile, {
    slug: 'lake-farm', name: 'Lake Farm Produce', verified: true, official: false, description: 'Fresh seasonal produce', logo: 'https://example.test/logo.webp',
    coverImage: 'https://example.test/cover.webp', location: 'Accra, Greater Accra', businessCategory: 'Groceries',
    // Public catalogue totals for the product page's "Sold by" card (no listings yet).
    catalogueStats: { productCount: 0, reviewCount: 0, rating: 0 },
    // Follower count and seller scores (services/vendorStanding.ts); no finished orders yet.
    standing: { followers: 0, newSeller: true, sellerScore: null, quality: null, speedScore: null, readyHours: null, cancellationRate: null, rating: 0, reviewCount: 0, orders: 0 },
  });
  assert.deepEqual(Object.keys(body).sort(), ['categories', 'productCount', 'vendor']);
  const registry = await admin.get(`/api/admin/vendors/${sellerId}`).expect(200);
  assert.equal(registry.body.vendor.ownerId, ownerId);
  assert.equal(registry.body.administration.email, 'vendor-private@example.test');
  assert.equal(registry.body.administration.registrationNumber, 'REG-SECRET');
  assert.equal(registry.body.administration.verificationStatus, 'verified');
  assert.equal((await Vendor.findById(sellerId).lean())?.administration, undefined);
  await shopper.get(`/api/admin/vendors/${sellerId}`).expect(401);
  await admin.patch(`/api/admin/vendors/${sellerId}/status`).set(header).send({ operationalStatus: 'paused' }).expect(200);
  await visitor.get(`${workspace}/profile`).expect(404);
  await owner.get(`${workspace}/orders`).expect(200);
  await admin.patch(`/api/admin/vendors/${sellerId}/status`).set(header).send({ operationalStatus: 'active' }).expect(200);
});

test('membership roles limit actions and an invitation alone grants no access', async () => {
  const invitedAt = new Date();
  await VendorMembership.create({ vendorId: sellerId, userId: staffId, role: 'catalog', status: 'invited',
    invitation: { invitedBy: ownerId, invitedAt, expiresAt: new Date(invitedAt.getTime() + 3_600_000) } });
  await staff.get(`${workspace}/products`).expect(404);
  const member = `/api/admin/vendors/${sellerId}/members/${staffId}`;
  await admin.put(member).set(header).send({ active: true, role: 'catalog', permissions: ['orders:read'] }).expect(400);
  const grant = await admin.put(member).set(header)
    .send({ active: true, role: 'catalog', permissions: ['catalog:read'] }).expect(200);
  assert.equal(grant.body.membership.invitation, undefined);
  await staff.get(`${workspace}/products`).expect(200);
  await staff.post(`${workspace}/products`).set(header).send(fields).expect(403);
  await staff.get(`${workspace}/orders`).expect(403);
  await admin.put(`/api/admin/vendors/${sellerId}/members/${ownerId}`).set(header).send({ active: false }).expect(409);
  await admin.patch(`/api/admin/vendors/${otherId}/status`).set(header).send({ status: 'approved' }).expect(200);
  await owner.get('/api/vendors/hill-farm/products').expect(200);
});

test('grouped orders preserve customer and vendor ownership, listing state, and snapshots', async () => {
  const product = (await owner.post(`${workspace}/products`).set(header)
    .send({ ...fields, vendorId: otherId, moderationStatus: 'approved' }).expect(201)).body.product;
  assert.equal(product.vendorId, sellerId);
  assert.equal(product.publicationStatus, 'draft');
  assert.equal(product.moderationStatus, 'pending');
  const line = { productId: product._id, variantId: product._id, quantity: 1 };
  const seller = new mongoose.Types.ObjectId(sellerId);
  assert.equal((await quoteCart(seller, [line])).problems.length, 1);
  const moderation = `/api/admin/vendors/${sellerId}/products/${product._id}/moderation`;
  await admin.patch(moderation).set(header).send({ moderationStatus: 'approved', updatedAt: '2000-01-01' }).expect(409);
  const published = (await owner.patch(`${workspace}/products/${product._id}`).set(header)
    .send({ publicationStatus: 'published' }).expect(200)).body.product;
  await admin.patch(moderation).set(header).send({ moderationStatus: 'approved', updatedAt: published.updatedAt }).expect(200);
  assert.equal((await quoteCart(seller, [line])).problems.length, 0);
  const listing = await visitor.get(`/api/products/${product._id}`).expect(200).expect('Cache-Control', 'no-store');
  assert.deepEqual(listing.body.product.seller, { name: 'Lake Farm Produce', slug: 'lake-farm', verified: true });
  assert.equal(listing.body.product.checkoutAvailable, false);
  assert.equal(listing.body.product.stock, 8, "an independent seller's real stock is public (since 2026-12-22)");
  assert.equal(listing.body.product.vendorId, undefined);
  assert.equal(listing.body.product.moderationStatus, undefined);
  await visitor.get('/api/products/manage/list').expect(401);
  await admin.get(`/api/products/manage/detail/${product._id}`).expect(404);
  await shopper.post('/api/cart').set(header).send({ productId: product._id, quantity: 1 }).expect(404);

  const secondProduct = (await owner.post('/api/vendors/hill-farm/products').set(header)
    .send({ ...fields, name: 'Hill Farm fruit', publicationStatus: 'published' }).expect(201)).body.product;
  await admin.patch(`/api/admin/vendors/${otherId}/products/${secondProduct._id}/moderation`).set(header)
    .send({ moderationStatus: 'approved', updatedAt: secondProduct.updatedAt }).expect(200);
  const publicList = await visitor.get('/api/products?category=fruit&view=card').expect(200)
    .expect('CDN-Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
  await visitor.get('/api/products?q=fruit').expect(200).expect('Cache-Control', 'no-store');
  await visitor.get('/api/products?vendor=lake-farm').expect(200).expect('Cache-Control', 'no-store');
  await visitor.get('/api/seo').query({ path: '/category/fruit' }).expect(200).expect('CDN-Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
  assert.deepEqual(publicList.body.products.map((item: { _id: string }) => item._id).sort(), [product._id, secondProduct._id].sort());
  assert.equal(publicList.body.pagination.total, 2);
  assert.equal(publicList.body.products[0].description, undefined);
  await visitor.get(`/api/products/${product._id}/reviews`).expect(200);
  await visitor.get(`/api/products/${product.slug}`).expect(200);
  await admin.patch(`/api/admin/vendors/${otherId}/status`).set(header).send({ operationalStatus: 'paused' }).expect(200);
  await owner.get('/api/vendors/hill-farm/products').expect(200);
  await owner.post('/api/vendors/hill-farm/products').set(header).send(fields).expect(409);
  await visitor.get(`/api/products/${secondProduct.slug}`).expect(404);
  await visitor.get(`/api/products/${secondProduct._id}/reviews`).expect(404);
  const searchMeta = await visitor.get('/api/seo').query({ path: `/products/${secondProduct.slug}` }).expect(200).expect('Cache-Control', 'no-store');
  assert.equal(searchMeta.body.status, 404);
  const sitemap = await visitor.get('/sitemap.xml').expect(200).expect('Cache-Control', 'no-store');
  assert.equal(sitemap.text.includes(`/products/${secondProduct.slug}`), false);
  await admin.patch(`/api/admin/vendors/${otherId}/status`).set(header).send({ operationalStatus: 'active' }).expect(200);
  const money = { subtotal: 20, tax: 2, deliveryFee: 23, total: 45, paymentMethod: 'cash' } as const;
  const parent = { ...money, subtotal: 40, tax: 4, deliveryFee: 46, total: 90, user: shopperId, checkoutKey: 'checkout-parent-001' };
  const child = { ...money, user: shopperId, vendorId: sellerId, customer: { name: 'Shopper', email: 'shopper@example.test' },
    items: [{ product: product._id, name: product.name, price: 20, image: fields.image, unit: 'kg', quantity: 1 }],
    deliveryOtp: '123456' };
  const created = await mongoose.connection.transaction(async (session) => {
    const [receipt] = await CustomerOrder.create([parent], { session });
    const [order] = await Order.create([{ ...child, parentOrderId: receipt!._id }], { session });
    await Order.create([{ ...child, parentOrderId: receipt!._id, vendorId: otherId,
      items: [{ ...child.items[0]!, product: secondProduct._id, name: secondProduct.name }] }], { session });
    return order!;
  });
  const { parentOrderId } = created;
  assert.ok(parentOrderId);
  assert.equal(created.vendorSnapshot?.name, 'Lake Farm Produce');
  assert.equal((await CustomerOrder.findById(parentOrderId).lean())?.checkoutKey, undefined);
  assert.deepEqual((await Order.find({ parentOrderId }).select('vendorId').lean()).map(order => String(order.vendorId)).sort(), [sellerId, otherId].sort());
  await assert.rejects(CustomerOrder.create(parent), { code: 11000 });
  await assert.rejects(Order.create({ ...child, parentOrderId }), /checkout transaction/);
  await assert.rejects(mongoose.connection.transaction(session => Order.create([{
    ...child, parentOrderId, user: staffId,
  }], { session })), /checkout for this customer/);
  await assert.rejects(mongoose.connection.transaction(session => Order.create([{
    ...child, parentOrderId, vendorId: otherId,
  }], { session })), /owned by the order vendor/);
  await assert.rejects(mongoose.connection.transaction(session => Order.create([{
    ...child, parentOrderId,
  }], { session })), { code: 11000 });
  const edited = await owner.patch(`${workspace}/products/${product._id}`).set(header).send({ name: 'New product title' }).expect(200);
  assert.equal(edited.body.product.moderationStatus, 'pending');
  assert.equal((await Order.findById(created._id))?.items[0]?.name, 'Avocados');
  await visitor.get(`/api/products/${product.slug}`).expect(404);
  await shopper.get(`/api/admin/orders/${created._id}`).expect(401);
  await admin.get(`/api/admin/orders/${created._id}`).expect(200);
  await admin.patch(`/api/admin/orders/${created._id}/status`).set(header).send({ status: 'Confirmed' }).expect(200);
  const audit = await VendorActivity.find({ targetOrderId: created._id }).select('vendorId actor platformActorId action').lean();
  assert.deepEqual(audit.map(event => event.action).sort(), ['platform-order-inspected', 'platform-order-status']);
  assert.ok(audit.every(event => String(event.vendorId) === sellerId && event.actor === login.email && event.platformActorId === 'admin'));
});

test('discovery applies the same visibility gate to search, category covers and detail', async () => {
  const category = await Category.create({ name: 'Seasonal Test Produce', slug: 'seasonal-test' });
  const pending = await Vendor.create({ name: 'Awaiting Review', slug: 'awaiting-review' });
  const incomplete = await Vendor.create({ name: 'Incomplete Profile', slug: 'incomplete-profile', status: 'approved', selfService: true });
  const active = { vendorId: sellerId, publicationStatus: 'published', moderationStatus: 'approved' } as const;
  const common = { ...fields, category: category.slug };
  const [visible, archived, rejected, missingStatus, blocked, unready] = await Product.create([
    { ...common, ...active, name: 'Seasonal Visible' },
    { ...common, ...active, name: 'Seasonal Archived', publicationStatus: 'archived' },
    { ...common, ...active, name: 'Seasonal Rejected', moderationStatus: 'rejected' },
    { ...common, ...active, name: 'Seasonal Missing Status' },
    { ...common, ...active, vendorId: pending._id, name: 'Seasonal Pending Seller' },
    { ...common, ...active, vendorId: incomplete._id, name: 'Seasonal Incomplete Seller' },
  ]);
  await Product.collection.updateOne({ _id: missingStatus!._id }, { $unset: { moderationStatus: '' } });
  for (const item of [archived!, rejected!, missingStatus!, blocked!, unready!]) {
    await visitor.get(`/api/products/${item._id}`).expect(404);
  }
  const search = await visitor.get('/api/products').query({ q: 'Seasonal', category: category.slug }).expect(200);
  assert.deepEqual(search.body.products.map((item: { _id: string }) => item._id), [String(visible!._id)]);
  // Kept by the CDN for a minute at most, then refreshed (middleware/cache.ts catalogueCache).
  const categories = await visitor.get('/api/categories').expect(200).expect('Cache-Control', 'public, max-age=0, must-revalidate')
    .expect('CDN-Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
  const publicCategory = categories.body.categories.find((item: { slug: string }) => item.slug === category.slug);
  assert.equal(publicCategory.productCount, 1);
  assert.equal(publicCategory.cover, visible!.image);
  await admin.patch(`/api/admin/vendors/${sellerId}/status`).set(header).send({ status: 'suspended', reason: 'Checking documents.', openOrders: 'keep' }).expect(200);
  await visitor.get(`/api/products/${visible!._id}`).expect(404);
  await owner.get(`${workspace}/products`).expect(404);
  await owner.get(`${workspace}/history`).expect(200);
});

test('storefront discovery pages vendor profiles, combined product filters and deals', async () => {
  const [accra, kumasi, hidden] = await Vendor.create([
    { slug: 'coastal-basket', name: 'Discovery Coastal', status: 'approved', location: 'Accra, Greater Accra',
      administration: { verificationStatus: 'verified', email: 'private@example.test' } },
    { slug: 'forest-basket', name: 'Discovery Forest', status: 'approved', location: 'Kumasi' },
    { slug: 'closed-basket', name: 'Discovery Closed', status: 'approved', operationalStatus: 'paused', location: 'Accra' },
  ]);
  const listing = { ...fields, description: 'Discovery produce', category: 'market-test', publicationStatus: 'published', moderationStatus: 'approved' } as const;
  const [top, value] = await Product.create([
    { ...listing, name: 'Discovery High Rating', vendorId: accra!._id, price: 40, originalPrice: 50, rating: 4.8, reviewCount: 5 },
    { ...listing, name: 'Discovery Best Saving', vendorId: accra!._id, price: 80, originalPrice: 110, rating: 4.6, reviewCount: 4 },
    { ...listing, name: 'Discovery No Stock', vendorId: accra!._id, stock: 0, originalPrice: 60, rating: 4.9, reviewCount: 6 },
    { ...listing, name: 'Discovery Other City', vendorId: kumasi!._id, originalPrice: 45, rating: 4.8, reviewCount: 3 },
    { ...listing, name: 'Discovery No Reviews', vendorId: accra!._id, originalPrice: 45, rating: 5, reviewCount: 0 },
    { ...listing, name: 'Discovery Hidden Vendor', vendorId: hidden!._id, originalPrice: 75, rating: 5, reviewCount: 2 },
  ]);

  const directory = await visitor.get('/api/vendors').query({ q: 'Discovery', limit: 1 }).expect(200).expect('Cache-Control', 'no-store');
  assert.equal(directory.body.vendors.length, 1);
  assert.equal(directory.body.hasNext, true);
  const next = await visitor.get('/api/vendors').query({ q: 'Discovery', limit: 1, page: 2 }).expect(200);
  assert.notEqual(next.body.vendors[0].slug, directory.body.vendors[0].slug);
  assert.equal(next.body.hasNext, false);
  assert.equal((await visitor.get('/api/vendors').query({ q: 'Discovery Closed' }).expect(200)).body.vendors.length, 0);
  await visitor.get('/api/vendors/closed-basket/profile').expect(404);
  const profile = (await visitor.get('/api/vendors/coastal-basket/profile').expect(200)).body.vendor;
  assert.equal(profile.verified, true);
  assert.equal(profile.administration, undefined);
  assert.equal(profile._id, undefined);
  assert.equal((await visitor.get('/api/seo').query({ path: '/vendors/coastal-basket' }).expect(200)).body.status, 200);
  assert.equal((await visitor.get('/api/seo').query({ path: '/vendors/closed-basket' }).expect(200)).body.status, 404);
  await visitor.get('/api/products?minRating=6').expect(400);

  const filters = { q: 'Discovery', category: 'market-test', location: 'accra', minRating: 4, minPrice: 30,
    maxPrice: 100, stock: 'in', onSale: true, sort: 'saving', limit: 1 };
  const first = await visitor.get('/api/products').query(filters).expect(200);
  assert.equal(first.body.pagination.total, 2);
  assert.equal(first.body.products[0]._id, String(value!._id));
  assert.equal(first.body.products[0].catalogueSaving, undefined);
  assert.equal(first.body.products[0].seller.verified, true);
  const second = await visitor.get('/api/products').query({ ...filters, page: 2, vendor: 'coastal-basket' }).expect(200);
  assert.equal(second.body.products[0]._id, String(top!._id));
  assert.equal((await visitor.get('/api/products').query({ ...filters, vendor: 'forest-basket' }).expect(200)).body.pagination.total, 0);
  assert.equal((await visitor.get('/api/products').query({ vendor: 'closed-basket' }).expect(200)).body.pagination.total, 0);
  const summary = await visitor.get('/api/products/offers/summary').expect(200);
  assert.equal(summary.body.categories.find((item: { slug: string }) => item.slug === 'market-test').count, 4);
});

test('the vendors page finds a store by what it sells or its business category, and counts the stores', async () => {
  await Category.create({ name: 'Zebrafruit Shelf', slug: 'zebrafruit-shelf' });
  const [sells, drafts, describes, shelved, hidden] = await Vendor.create([
    { slug: 'asante-pantry', name: 'Asante Pantry', status: 'approved' },
    { slug: 'bono-larder', name: 'Bono Larder', status: 'approved' },
    { slug: 'volta-growers', name: 'Volta Growers', status: 'approved', businessCategory: 'Zebrafruit farming' },
    { slug: 'ashanti-stall', name: 'Ashanti Stall', status: 'approved' },
    { slug: 'quiet-zebrafruit', name: 'Quiet Counter', status: 'pending' },
  ]);
  const listing = { ...fields, publicationStatus: 'published', moderationStatus: 'approved' } as const;
  await Product.create({ ...listing, vendorId: sells!._id, name: 'Zebrafruit jam' });
  await Product.create({ ...listing, vendorId: drafts!._id, name: 'Zebrafruit draft', publicationStatus: 'draft' });
  await Product.create({ ...listing, vendorId: shelved!._id, name: 'Plain jar', category: 'zebrafruit-shelf' });
  await Product.create({ ...listing, vendorId: hidden!._id, name: 'Zebrafruit hidden' });
  const slugs = (body: { vendors: { slug: string }[] }) => body.vendors.map((vendor) => vendor.slug).sort();

  // A published product's name, a business category and (through the category's name) a product's category; never a
  // draft, and never a store that isn't public.
  const found = (await visitor.get('/api/vendors').query({ view: 'directory', q: 'zebrafruit' }).expect(200)).body;
  assert.deepEqual(slugs(found), ['ashanti-stall', 'asante-pantry', 'volta-growers'].sort());
  assert.equal(found.total, 3);
  assert.equal(found.pages, 1);
  const byCategory = (await visitor.get('/api/vendors').query({ view: 'directory', q: 'Zebrafruit shelf' }).expect(200)).body;
  assert.deepEqual(slugs(byCategory), ['ashanti-stall']);
  assert.ok(![sells, drafts, describes, shelved, hidden].some((vendor) => JSON.stringify(found).includes(String(vendor!._id))), 'no database IDs');
  // Other lists still match the business name only.
  assert.deepEqual((await visitor.get('/api/vendors').query({ q: 'zebrafruit' }).expect(200)).body.vendors, []);
  const paged = (await visitor.get('/api/vendors').query({ view: 'directory', q: 'zebrafruit', limit: 2, page: 2 }).expect(200)).body;
  assert.deepEqual([paged.total, paged.pages, paged.vendors.length], [3, 2, 1]);
});

test('vendor directory cards preview in-stock public listings and profiles list the seller categories', async () => {
  const [shop] = await Vendor.create([
    { slug: 'preview-basket', name: 'Preview Basket', status: 'approved', location: 'Tema', description: 'Fresh herbs', coverImage: 'https://example.com/shop.jpg' },
    { slug: 'quiet-basket', name: 'Preview Quiet', status: 'approved' },
  ]);
  const listing = { ...fields, publicationStatus: 'published', moderationStatus: 'approved', vendorId: shop!._id } as const;
  // Created one at a time so "newest first" is well defined.
  for (const product of [
    { name: 'Preview One', category: 'herbs', rating: 5, reviewCount: 3 },
    { name: 'Preview Two', category: 'herbs', rating: 3, reviewCount: 1 },
    { name: 'Preview Three', category: 'greens' },
    { name: 'Preview Four', category: 'greens' },
    { name: 'Preview Sold Out', category: 'herbs', stock: 0 },
    { name: 'Preview Draft', category: 'roots', publicationStatus: 'draft', rating: 5, reviewCount: 10 },
    { name: 'Preview Pending', category: 'roots', moderationStatus: 'pending' },
  ] as const) await Product.create({ ...listing, ...product });
  // A GreenFarm product saved before listings had an owner still belongs to GreenFarm's profile.
  await Product.collection.insertOne({ ...fields, name: 'Preview Legacy', category: 'legacy-shelf', slug: 'preview-legacy',
    discount: 0, originalPrice: fields.price, rating: 0, reviewCount: 0, createdAt: new Date(), updatedAt: new Date() });

  const { body } = await visitor.get('/api/vendors').query({ q: 'Preview' }).expect(200);
  const card = body.vendors.find((vendor: { slug: string }) => vendor.slug === 'preview-basket');
  // Newest three in-stock, published and approved listings; sold-out, draft and pending listings are left out.
  assert.deepEqual(card.products.map((product: { name: string }) => product.name), ['Preview Four', 'Preview Three', 'Preview Two']);
  assert.deepEqual(Object.keys(card.products[0]).sort(), ['_id', 'image', 'name', 'slug']);
  assert.equal(card.description, 'Fresh herbs');
  assert.equal(card.official, false);
  assert.equal(card._id, undefined);
  assert.equal(card.vendorId, undefined);
  assert.deepEqual(body.vendors.find((vendor: { slug: string }) => vendor.slug === 'quiet-basket').products, []);

  const directory = (await visitor.get('/api/vendors').query({
    view: 'directory', q: 'Preview', category: 'herbs', minRating: '4.5', location: 'Tema', sort: 'rating', limit: 1,
  }).expect(200)).body;
  assert.equal(directory.hasNext, false);
  assert.equal(directory.pages, 1);
  assert.ok(directory.locations.includes('Tema'));
  assert.deepEqual(directory.vendors.map((vendor: { slug: string }) => vendor.slug), ['preview-basket']);
  assert.equal(directory.vendors[0].coverImage, 'https://example.com/shop.jpg');
  assert.deepEqual(directory.vendors[0].catalogueStats, { productCount: 5, reviewCount: 4, rating: 4.5 });
  assert.equal(directory.vendors[0].vendorId, undefined);
  const excluded = (await visitor.get('/api/vendors').query({ view: 'directory', q: 'Preview', category: 'roots' }).expect(200)).body;
  assert.deepEqual(excluded.vendors, []);
  // Numbered pages: both Preview sellers and GreenFarm (it sells "Preview Legacy"), one per page, fill three pages;
  // an empty result still reports one page.
  const paged = (await visitor.get('/api/vendors').query({ view: 'directory', q: 'Preview', limit: 1, page: 3 }).expect(200)).body;
  assert.deepEqual([paged.total, paged.pages], [3, 3]);
  assert.equal(paged.vendors.length, 1);
  assert.equal(paged.hasNext, false);
  const everyPage = await Promise.all([1, 2, 3].map(async (number) =>
    (await visitor.get('/api/vendors').query({ view: 'directory', q: 'Preview', limit: 1, page: number }).expect(200)).body.vendors[0].slug));
  assert.deepEqual(everyPage.sort(), ['greenfarm', 'preview-basket', 'quiet-basket']);
  assert.equal(excluded.pages, 1);

  const page = (await visitor.get('/api/vendors/preview-basket/profile').expect(200)).body;
  // Out-of-stock listings are still public, so they count; unpublished and unmoderated ones don't.
  assert.deepEqual(page.categories, [{ slug: 'herbs', count: 3 }, { slug: 'greens', count: 2 }]);
  assert.equal(page.productCount, 5);
  // The "Sold by" card's totals count the same public listings.
  assert.equal(page.vendor.catalogueStats.productCount, 5);
  assert.equal(typeof page.vendor.catalogueStats.rating, 'number');
  assert.equal(typeof page.vendor.joinedAt, 'string');
  assert.equal(page.vendor.official, false);
  assert.equal(page.vendor.vendorId, undefined);
  assert.equal(page.vendor.administration, undefined);
  assert.deepEqual((await visitor.get('/api/vendors/quiet-basket/profile').expect(200)).body.categories, []);
  await visitor.get('/api/vendors/closed-basket/profile').expect(404);

  const greenFarm = (await visitor.get('/api/vendors/greenfarm/profile').expect(200)).body;
  assert.equal(greenFarm.vendor.official, true);
  // GreenFarm's own shop shares the site's name, so its title says "Store" instead of repeating "GreenFarm".
  const officialMeta = (await visitor.get('/api/seo').query({ path: '/vendors/greenfarm' }).expect(200)).body;
  assert.equal(officialMeta.title, 'GreenFarm Store | GreenFarm');
  assert.equal((await visitor.get('/api/seo').query({ path: '/vendors/preview-basket' }).expect(200)).body.title, 'Preview Basket | GreenFarm');
  assert.ok(greenFarm.categories.some((category: { slug: string }) => category.slug === 'legacy-shelf'));
  assert.ok(!greenFarm.categories.some((category: { slug: string }) => ['herbs', 'greens'].includes(category.slug)));
  const official = (await visitor.get('/api/vendors').query({ q: 'GreenFarm' }).expect(200)).body.vendors[0];
  assert.ok(official.products.some((product: { name: string }) => product.name === 'Preview Legacy'));
});
