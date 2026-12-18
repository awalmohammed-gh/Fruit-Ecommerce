/**
 * Unit tests for pages/seller/lib/navigation.ts (Phase 9 seller workspace), run with node:test.
 * They check that the sidebar shows only the pages a member's permissions and the business status allow, that a
 * suspended business keeps its overview and order history, that page addresses map to their navigation entry, and
 * that "ready to sell" matches the server's rule. These are display rules: the API enforces access on its own.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sellerCanOpen, sellerPageFor, sellerReady, visibleSellerNavigation } from '../src/pages/seller/lib/navigation.ts';

const paths = (seller: Parameters<typeof visibleSellerNavigation>[0]) =>
  visibleSellerNavigation(seller).flatMap(section => section.items.map(item => item.path));

test('the sidebar follows the member\'s permissions and the business status', () => {
  const owner = ['catalog:read', 'catalog:write', 'orders:read', 'orders:write', 'analytics:read', 'settings:read', 'settings:write', 'activity:read', 'members:invite'];
  assert.deepEqual(paths({ status: 'approved', permissions: owner }), ['overview', 'products', 'orders', 'analytics', 'profile']);
  assert.deepEqual(paths({ status: 'approved', permissions: ['catalog:read', 'catalog:write'] }), ['overview', 'products']);
  assert.deepEqual(paths({ status: 'approved', permissions: ['orders:read'] }), ['overview', 'orders']);
  // Under review or rejected: nothing but the overview, whatever the role.
  assert.deepEqual(paths({ status: 'pending', permissions: owner }), ['overview']);
  assert.deepEqual(paths({ status: 'rejected', permissions: owner }), ['overview']);
  // Suspended: the order history endpoint still answers, the rest of the workspace doesn't.
  assert.deepEqual(paths({ status: 'suspended', permissions: owner }), ['overview', 'orders']);
  assert.deepEqual(paths({ status: 'suspended', permissions: ['catalog:read'] }), ['overview']);
  assert.equal(sellerCanOpen({ status: 'approved', permissions: [] }, { path: 'analytics', permission: 'analytics:read' }), false);
});

test('workspace addresses map to their page, and only under the current business', () => {
  assert.equal(sellerPageFor('/seller/farm-a/orders', 'farm-a')?.label, 'Orders');
  assert.equal(sellerPageFor('/seller/farm-a/orders/665f1', 'farm-a')?.path, 'orders');
  assert.equal(sellerPageFor('/seller/farm-a/unknown', 'farm-a'), undefined);
  assert.equal(sellerPageFor('/seller/farm-b/orders', 'farm-a'), undefined);
});

test('a business is ready to sell only when approved, active and (if self-registered) with a completed profile', () => {
  assert.equal(sellerReady({ status: 'approved' }), true);
  assert.equal(sellerReady({ status: 'approved', operationalStatus: 'paused' }), false);
  assert.equal(sellerReady({ status: 'approved', selfService: true }), false);
  assert.equal(sellerReady({ status: 'approved', selfService: true, profileCompletedAt: '2026-12-01T00:00:00Z' }), true);
  assert.equal(sellerReady({ status: 'suspended' }), false);
});
