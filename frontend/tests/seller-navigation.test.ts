/**
 * Unit tests for pages/seller/lib/navigation.ts (Phase 9 seller workspace), run with node:test.
 * They check that the sidebar shows only the pages a member's permissions and the business status allow, that a
 * suspended business keeps its overview and order history, that page addresses map to their navigation entry, and
 * that "ready to sell" matches the server's rule, and that listing states read the seller's and GreenFarm's decisions
 * correctly. These are display rules: the API enforces access and visibility on its own.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sellerCanOpen, sellerPageFor, sellerReady, visibleSellerNavigation } from '../src/pages/seller/lib/navigation.ts';
import { listingFromParam, listingState } from '../src/pages/seller/lib/listings.ts';
import { progressSteps, sellerActions, stageFromParam } from '../src/pages/seller/lib/orders.ts';

const paths = (seller: Parameters<typeof visibleSellerNavigation>[0]) =>
  visibleSellerNavigation(seller).flatMap(section => section.items.map(item => item.path));

test('the sidebar follows the member\'s permissions and the business status', () => {
  const owner = ['catalog:read', 'catalog:write', 'orders:read', 'orders:write', 'analytics:read', 'settings:read', 'settings:write', 'activity:read', 'members:invite'];
  assert.deepEqual(paths({ status: 'approved', permissions: owner }), ['overview', 'products', 'products/new', 'inventory', 'orders', 'analytics', 'profile']);
  assert.deepEqual(paths({ status: 'approved', permissions: ['catalog:read', 'catalog:write'] }), ['overview', 'products', 'products/new', 'inventory']);
  // Reading the catalogue without editing it: no Add product.
  assert.deepEqual(paths({ status: 'approved', permissions: ['catalog:read'] }), ['overview', 'products', 'inventory']);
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
  // The longest match wins: Add product is its own page, an edited listing belongs to Products.
  assert.equal(sellerPageFor('/seller/farm-a/products/new', 'farm-a')?.label, 'Add product');
  assert.equal(sellerPageFor('/seller/farm-a/products/665f1', 'farm-a')?.label, 'Products');
  assert.equal(sellerPageFor('/seller/farm-a/products/', 'farm-a')?.label, 'Products');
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

test('a listing\'s state combines the seller\'s publication choice with GreenFarm\'s review', () => {
  assert.equal(listingState({ publicationStatus: 'archived', moderationStatus: 'approved' }).state, 'archived');
  assert.equal(listingState({ publicationStatus: 'draft', moderationStatus: 'pending' }).state, 'draft');
  assert.equal(listingState({ publicationStatus: 'published', moderationStatus: 'pending' }).state, 'review');
  assert.equal(listingState({ publicationStatus: 'published', moderationStatus: 'rejected' }).state, 'rejected');
  assert.equal(listingState({ publicationStatus: 'published', moderationStatus: 'approved' }).state, 'live');
  // Older GreenFarm records have neither status and are live.
  assert.equal(listingState({}).state, 'live');
  assert.equal(listingFromParam('archived'), 'archived');
  assert.equal(listingFromParam('everything'), 'all');
  assert.equal(listingFromParam(null), 'all');
});

test('order actions and progress follow the fulfilment rules', () => {
  assert.deepEqual(sellerActions('Order Placed'), ['Confirmed', 'Cancelled']);
  assert.deepEqual(sellerActions('Confirmed'), ['Packed', 'Cancelled']);
  assert.deepEqual(sellerActions('Packed'), ['Cancelled']);
  // Once a rider has it, or it's finished, the seller can't change it.
  for (const status of ['Assigned', 'Out for Delivery', 'Delivered', 'Cancelled']) assert.deepEqual(sellerActions(status), []);
  const states = (status: string, fulfilment: 'delivery' | 'pickup' = 'delivery', reached: string[] = []) =>
    progressSteps(status, fulfilment, reached).map(step => `${step.label}:${step.state}`);
  assert.deepEqual(states('Confirmed'), ['Placed:done', 'Confirmed:current', 'Packed:upcoming', 'With the rider:upcoming', 'Delivered:upcoming']);
  assert.deepEqual(states('Assigned'), ['Placed:done', 'Confirmed:done', 'Packed:done', 'With the rider:current', 'Delivered:upcoming']);
  assert.deepEqual(states('Delivered'), ['Placed:done', 'Confirmed:done', 'Packed:done', 'With the rider:done', 'Delivered:done']);
  assert.deepEqual(states('Packed', 'pickup'), ['Placed:done', 'Confirmed:done', 'Packed:current', 'Collected:upcoming']);
  assert.deepEqual(states('Cancelled', 'delivery', ['Order Placed', 'Confirmed', 'Cancelled']), ['Placed:done', 'Confirmed:done', 'Cancelled:current']);
  assert.equal(stageFromParam('needs-action'), 'needs-action');
  assert.equal(stageFromParam('lost'), 'all');
});
