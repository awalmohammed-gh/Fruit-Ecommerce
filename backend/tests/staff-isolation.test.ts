/**
 * Staff work apart from each other: every admin address is tried with every duty (the jobs of the Add administrator form,
 * frontend/src/pages/admin/lib/staffJobs.ts), and only the duty it belongs to gets in. A new address without an owner
 * here fails the test, so nobody can add one and forget to say whose work it is. The Super Admin opens everything.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/database.js';
import { requestLimits } from '../config/rateLimits.js';
import { adminRoutes } from '../routes/adminRoutes.js';
import type { AppConfig } from '../types.js';
import { browser } from './agent.js';
import { header } from './partners.js';

const login = { email: 'owner@greenfarm.test', password: 'Static-admin-pass' };
const config: Partial<AppConfig> = {
  jwtSecret: randomBytes(48).toString('hex'), authLimit: 1000, secureCookies: false, sameSite: 'lax', admin: login, origins: ['https://shop.greenfarm.test'],
};
const app = createApp(config);
const owner = browser(app);
let database: MongoMemoryReplSet;
before(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(database.getUri('greenfarm_staff_isolation'));
  await owner.post('/api/auth/admin/login').set(header).send(login).expect(200);
});
after(async () => { await mongoose.disconnect(); await database?.stop(); });

/** Whose work an address is. "everyone": a person's own account. "owner": the Super Admin alone. The first match counts. */
const WORK: [RegExp, string][] = [
  [/^\w+ \/(account|preferences|overview)/, 'everyone'],
  [/^\w+ \/administrators/, 'owner'], [/^GET \/audit-log/, 'owner'], [/moderation-log$/, 'owner'], [/^GET \/vendors\/:vendorId\/activity/, 'owner'],
  [/^PUT \/delivery\/(payment-)?settings/, 'owner'], [/^PUT \/finance\/(settings|rates)/, 'owner'], [/^POST \/finance\/agreements\/remind/, 'owner'],
  [/brand-campaigns\/:id\/(approve|send-back)$/, 'owner'],
  // GreenFarm's own arrivals change stock and orders, so they need both duties.
  [/^(POST|PATCH) \/preorders\//, 'owner'],
  [/^\w+ \/(vendors\/:vendorId\/products|marketplace\/products|selling-units|product-types|uploads)/, 'products'],
  [/^\w+ \/(seller-applications|vendors)/, 'vendors'],
  [/^\w+ \/(marketplace|content|banners|notifications)/, 'marketing'],
  [/^\w+ \/customers/, 'customers'],
  [/^GET \/orders\/(summary|revenue|products)/, 'reports'],
  [/^\w+ \/orders\/:id\/(partner|no-rider|handover|complete)/, 'delivery'],
  [/^\w+ \/(orders|preorders)/, 'orders'],
  [/^\w+ \/delivery\/(cash|hand-ins|mobile-money|shortages)/, 'finance'], [/^\w+ \/finance/, 'finance'],
  [/^\w+ \/delivery/, 'delivery'],
];

test('every admin address opens for one duty only, and for the Super Admin', async () => {
  const { STAFF_JOBS } = await import(new URL('../../frontend/src/pages/admin/lib/staffJobs.ts', import.meta.url).href) as { STAFF_JOBS: { key: string; permissions: string[] }[] };
  assert.equal(new Set(STAFF_JOBS.flatMap((job) => job.permissions)).size, STAFF_JOBS.flatMap((job) => job.permissions).length, 'no permission is in two jobs');
  const staff = new Map<string, ReturnType<typeof browser>>();
  for (const { key, permissions } of STAFF_JOBS) {
    const agent = browser(app), email = `${key}@greenfarm.test`, temporaryPassword = 'Temporary-pass-123', own = 'Permanent-pass-456';
    await owner.post('/api/admin/administrators').set(header).send({ fullName: key, email, temporaryPassword, permissions }).expect(201);
    await agent.post('/api/auth/admin/login').set(header).send({ email, password: temporaryPassword }).expect(200);
    await agent.patch('/api/admin/account/password').set(header).send({ currentPassword: temporaryPassword, newPassword: own, confirmPassword: own }).expect(200);
    staff.set(key, agent);
  }
  const layers = (adminRoutes({ ...config, requestLimits } as AppConfig) as unknown as { stack: { route?: { path: string; methods: Record<string, boolean> } }[] }).stack;
  const routes = layers.flatMap(({ route }) => (route ? Object.keys(route.methods).map((method) => ({ method: method.toUpperCase(), path: route.path })) : []));
  assert.ok(routes.length > 90, `only ${routes.length} addresses found`);
  const wrong: string[] = [], opened = new Set<string>();
  for (const { method, path } of routes) {
    const name = `${method} ${path}`, work = WORK.find(([pattern]) => pattern.test(name))?.[1];
    if (!work) { wrong.push(`${name}: say whose work this is`); continue; }
    const address = `/api/admin${path.replace(/:\w+/g, () => String(new mongoose.Types.ObjectId()))}`;
    const ask = async (agent: ReturnType<typeof browser>) => (await agent[method.toLowerCase() as 'get'](address).set(header).send(method === 'GET' ? undefined : {})).status;
    for (const [key, agent] of staff) {
      const mine = work === key || work === 'everyone';
      // Their own changes aren't sent: what matters is that nobody else gets through.
      if (mine && method !== 'GET') continue;
      const status = await ask(agent);
      if (mine ? status === 401 || status === 403 || status === 429 || status >= 500 : status !== 403) wrong.push(`${name} as ${key}: ${status}`);
      if (mine) opened.add(key);
    }
    if (method === 'GET') { const status = await ask(owner); if ([401, 403, 429, 500].includes(status)) wrong.push(`${name} as the Super Admin: ${status}`); }
  }
  assert.deepEqual(wrong, []);
  assert.deepEqual([...opened].sort(), STAFF_JOBS.map((job) => job.key).sort(), 'every duty has something to open');

  // The same for admin work outside /api/admin.
  const others: [string, string, string][] = [['get', '/api/products/manage/list', 'products'], ['get', '/api/categories/manage', 'products'], ['get', '/api/products/stats', 'products'], ['post', '/api/products', 'products'],
    ['get', '/api/products/manage/report', 'reports'], ['post', '/api/admin/notifications/broadcast', 'marketing']];
  for (const [method, address, work] of others) for (const [key, agent] of staff) if (key !== work)
    assert.equal((await agent[method as 'get'](address).set(header).send(method === 'get' ? undefined : {})).status, 403, `${method} ${address} as ${key}`);
});
