import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STAFF_JOBS, extraPermissions, jobTitle, jobsOf, toggleJob } from '../src/pages/admin/lib/staffJobs.ts';

const job = (key: string) => STAFF_JOBS.find((entry) => entry.key === key)!;
const staff = (permissions: string[]) => ({ platformRole: 'platform-admin' as const, permissions });

test('every permission belongs to one job only; the audit logs to none', () => {
  const server = readFileSync(new URL('../../backend/config/platformPermissions.ts', import.meta.url), 'utf8');
  const known = [...server.split('platformPermissions = [')[1]!.split(']')[0]!.matchAll(/'([^']+)'/g)].map((match) => match[1]!);
  // Not a Set: a permission in two jobs would let one duty see another's work.
  assert.deepEqual([...STAFF_JOBS.flatMap((entry) => entry.permissions), 'activity:read'].sort(), known.sort());
});

test('giving and taking away jobs', () => {
  const finance = toggleJob([], job('finance'));
  assert.deepEqual(finance, ['finance:read', 'finance:write']);
  const both = toggleJob(toggleJob(finance, job('delivery')), job('customers'));
  assert.deepEqual(jobsOf(both).map((entry) => entry.key), ['finance', 'delivery', 'customers']);
  assert.deepEqual(jobsOf(toggleJob(both, job('customers'))).map((entry) => entry.key), ['finance', 'delivery']);
  assert.deepEqual(toggleJob(finance, job('finance')), []);
  // A permission chosen by hand stays when a job goes.
  assert.deepEqual(toggleJob([...finance, 'activity:read'], job('finance')), ['activity:read']);
});

test('what a person is called', () => {
  assert.equal(jobTitle({ platformRole: 'super-admin', permissions: [] }), 'Super Admin');
  assert.equal(jobTitle(staff(['finance:read', 'finance:write'])), 'Finance manager');
  assert.equal(jobTitle(staff([...job('finance').permissions, ...job('orders').permissions, ...job('delivery').permissions])), 'Finance, Orders and Delivery manager');
  assert.equal(jobTitle(staff(['finance:read'])), 'Administrator');
  assert.deepEqual(extraPermissions(['finance:read', 'orders:read', 'orders:write']), ['finance:read']);
});
