/**
 * Every address of the API has a guard in front of it. The addresses are read from the route files, so a new one is
 * checked by itself: when it needs no sign-in on purpose, add it to PUBLIC; anything else that answers a stranger fails.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const MOUNTS: Record<string, string[]> = {
  auth: ['/api/auth'], address: ['/api/addresses'], cart: ['/api/cart'], product: ['/api/products'], category: ['/api/categories'],
  admin: ['/api/admin'], vendor: ['/api/vendors'], follow: ['/api/follows'], wishlist: ['/api/wishlist'], order: ['/api/orders'],
  checkout: ['/api/checkout'], delivery: ['/api/delivery'], content: ['/api/content'], home: ['/api/home'],
  notification: ['/api/notifications', '/api/admin/notifications', '/api/delivery/notifications'],
};
const PUBLIC = new Set([
  // Signing in, up and out, and forgotten passwords.
  'POST /api/auth/register', 'POST /api/auth/register/verify', 'POST /api/auth/register/resend', 'POST /api/auth/login', 'POST /api/auth/logout', 'GET /api/auth/me',
  'POST /api/auth/forgot-password', 'POST /api/auth/reset-password/validate', 'POST /api/auth/reset-password',
  'POST /api/auth/admin/entry', 'POST /api/auth/admin/login', 'POST /api/auth/admin/logout', 'GET /api/auth/admin/me',
  'POST /api/delivery/application', 'POST /api/delivery/application/status', 'POST /api/delivery/activate', 'POST /api/delivery/login', 'POST /api/delivery/logout', 'GET /api/delivery/me',
  'POST /api/delivery/forgot-password', 'POST /api/delivery/reset-password/validate', 'POST /api/delivery/reset-password',
  // The shop itself.
  'GET /api/products', 'GET /api/products/offers/summary', 'GET /api/products/:id', 'GET /api/products/:id/reviews', 'GET /api/categories',
  'GET /api/vendors', 'GET /api/vendors/:vendorSlug/profile', 'GET /api/vendors/application/agreements', 'GET /api/orders/pricing', 'POST /api/orders/quote',
  'GET /api/content', 'GET /api/content/featured/sellers', 'GET /api/content/promotions', 'GET /api/content/promotions/:slug', 'POST /api/content/promotions/:slug/count',
  'GET /api/home/affordable', 'GET /api/home/popular', 'GET /api/home/products', 'GET /api/home/sponsored', 'GET /api/home/sponsored-stores', 'GET /api/home/official-store', 'GET /api/home/boost-plans', 'POST /api/home/shown',
  // Brands asking for adverts, and paying with their private link.
  'GET /api/content/brand-pictures', 'POST /api/content/brand-pictures/:id/seen', 'POST /api/content/brand-pictures/:id/opened', 'GET /api/content/brand-options',
  'POST /api/content/brand-enquiries', 'POST /api/content/brand-pay', 'POST /api/content/brand-pay/start', 'POST /api/content/brand-pay/renew', 'POST /api/content/brand-results',
]);
/** What an administrator without any duty still reaches: their own account and bell, and a dashboard that is empty for them. */
const OWN_ACCOUNT = /^\/api\/admin\/(account|preferences|overview|notifications)(\/|$)/;

const routes = Object.entries(MOUNTS).flatMap(([file, bases]) => bases.flatMap((base) =>
  [...readFileSync(`routes/${file}Routes.ts`, 'utf8').matchAll(/\b(router|workspace)\.(get|post|put|patch|delete)\('([^']+)'/g)].map(([, router, method, path]) =>
    ({ method: method as 'get', path: `${base}${router === 'workspace' ? '/:vendorSlug' : ''}${path === '/' ? '' : path}` }))));
const name = ({ method, path }: { method: string; path: string }) => `${method.toUpperCase()} ${path}`;
const boss = { email: 'boss@greenfarm.test', password: 'Static-admin-pass' }, helper = { email: 'helper@greenfarm.test', password: 'Helper-pass-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: boss, authLimit: 100_000 });
const stranger = browser(app), customer = browser(app), staff = browser(app);
let database: MongoMemoryReplSet | undefined;

/** Every route's answer to `who`, as "GET /address 200", for the routes whose answer isn't one of `expected`. */
async function unexpected(who: typeof stranger, among: typeof routes, expected: number[]) {
  const found: string[] = [];
  for (const route of among) {
    const { status } = await who[route.method](route.path.replace(/:\w+/g, String(new mongoose.Types.ObjectId()))).set(header);
    if (!expected.includes(status)) found.push(`${name(route)} ${status}`);
  }
  return found;
}

before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_route_guards'));
  await customer.post('/api/auth/register').set(header).send({ fullName: 'Ama Owusu', email: 'ama@example.com', password: 'Fresh-pass-123' }).expect(201);
  const root = browser(app), temporaryPassword = 'Temporary-pass-123';
  await root.post('/api/auth/admin/login').set(header).send(boss).expect(200);
  await root.post('/api/admin/administrators').set(header).send({ fullName: 'Esi Helper', email: helper.email, temporaryPassword, permissions: [] }).expect(201);
  await staff.post('/api/auth/admin/login').set(header).send({ email: helper.email, password: temporaryPassword }).expect(200);
  await staff.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: helper.password, confirmPassword: helper.password }).expect(200);
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

test('every route file is checked', () => {
  assert.deepEqual(readdirSync('routes').map((file) => file.replace('Routes.ts', '')).sort(), Object.keys(MOUNTS).sort());
  assert.deepEqual([...PUBLIC].filter((address) => !routes.some((route) => name(route) === address)), [], 'an address here no longer exists');
});
test('a stranger is asked to sign in everywhere but the public addresses', async () => {
  assert.deepEqual(await unexpected(stranger, routes.filter((route) => !PUBLIC.has(name(route))), [401]), []);
});
test("a customer's sign-in opens nothing of the management or the riders", async () => {
  assert.deepEqual(await unexpected(customer, routes.filter((route) => /^\/api\/(admin|delivery)\//.test(route.path) && !PUBLIC.has(name(route))), [401]), []);
});
test("a customer can't open a seller's workspace they don't belong to", async () => {
  assert.deepEqual(await unexpected(customer, routes.filter((route) => route.path.startsWith('/api/vendors/:vendorSlug') && !PUBLIC.has(name(route))), [404]), []);
});
test('an administrator without duties opens only their own account', async () => {
  assert.deepEqual(await unexpected(staff, routes.filter((route) => route.path.startsWith('/api/admin') && !OWN_ACCOUNT.test(route.path)), [403]), []);
});
