/**
 * Unit tests for pages/seller/lib/navigation.ts (Phase 9 seller workspace), run with node:test.
 * They check that the sidebar shows only the pages a member's permissions and the business status allow, that a
 * suspended business keeps its overview and order history, that page addresses map to their navigation entry, and
 * that "ready to sell" matches the server's rule, and that listing states read the seller's and GreenFarm's decisions
 * correctly, that analytics bars group by day or week, and that team access reads plainly. These are display rules: the API enforces access and visibility on its own.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sellerCanOpen, sellerPageFor, sellerReady, visibleSellerNavigation } from '../src/pages/seller/lib/navigation.ts';
import { listingFromParam, listingState } from '../src/pages/seller/lib/listings.ts';
import { activityText } from '../src/pages/seller/lib/activity.ts';
import { progressSteps, sellerActions, sellerStatusLabel, stageFromParam } from '../src/pages/seller/lib/orders.ts';
import { salesBuckets } from '../src/pages/seller/lib/analytics.ts';
import { STAFF_ROLES, accessSummary } from '../src/pages/seller/lib/team.ts';

const paths = (seller: Parameters<typeof visibleSellerNavigation>[0]) =>
  visibleSellerNavigation(seller).flatMap(section => section.items.map(item => item.path));

test('the sidebar follows the member\'s permissions and the business status', () => {
  const owner = ['catalog:read', 'catalog:write', 'orders:read', 'orders:write', 'analytics:read', 'settings:read', 'settings:write', 'activity:read', 'members:invite', 'earnings:read', 'payouts:write'];
  assert.deepEqual(paths({ status: 'approved', permissions: owner }), ['overview', 'notifications', 'products', 'products/new', 'inventory', 'promotions', 'boosts', 'orders', 'preorders', 'analytics', 'earnings', 'profile', 'agreements', 'settings']);
  assert.deepEqual(paths({ status: 'approved', permissions: ['catalog:read', 'catalog:write'] }), ['overview', 'notifications', 'products', 'products/new', 'inventory', 'promotions', 'boosts', 'agreements']);
  // Settings opens with either of its sections: the stock setting (settings:read) or the team (members:invite).
  assert.deepEqual(paths({ status: 'approved', permissions: ['settings:read'] }), ['overview', 'notifications', 'agreements', 'settings']);
  assert.deepEqual(paths({ status: 'approved', permissions: ['members:invite'] }), ['overview', 'notifications', 'agreements', 'settings']);
  // Reading the catalogue without editing it: no Add product.
  assert.deepEqual(paths({ status: 'approved', permissions: ['catalog:read'] }), ['overview', 'notifications', 'products', 'inventory', 'boosts', 'agreements']);
  assert.deepEqual(paths({ status: 'approved', permissions: ['orders:read'] }), ['overview', 'notifications', 'orders', 'preorders', 'agreements']);
  // Under review or rejected: nothing but the overview, whatever the role.
  assert.deepEqual(paths({ status: 'pending', permissions: owner }), ['overview']);
  assert.deepEqual(paths({ status: 'rejected', permissions: owner }), ['overview']);
  // Suspended: notices, the order history and the seller's money still answer, the rest of the workspace doesn't.
  assert.deepEqual(paths({ status: 'suspended', permissions: owner }), ['overview', 'notifications', 'orders', 'earnings', 'agreements']);
  assert.deepEqual(paths({ status: 'suspended', permissions: ['catalog:read'] }), ['overview', 'notifications', 'agreements']);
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

test('a listing GreenFarm removed stays removed, whatever the seller chose (Phase 10)', () => {
  for (const publicationStatus of ['published', 'draft', 'archived'] as const) {
    const state = listingState({ publicationStatus, moderationStatus: 'removed' });
    assert.equal(state.state, 'removed');
    assert.equal(state.tone, 'danger');
  }
  assert.equal(listingFromParam('removed'), 'removed');
  // Trusted sellers are told their drafts go straight to the store when published.
  assert.match(listingState({ publicationStatus: 'draft' }, true).explanation, /put it in the store/);
  assert.match(listingState({ publicationStatus: 'draft' }).explanation, /for review/);
});

test('activity lines carry GreenFarm\'s reason and trust changes (Phase 10)', () => {
  assert.equal(
    activityText({ _id: 'a', action: 'product-moderated', productName: 'Kale', moderationStatus: 'removed', reason: 'Not food.', createdAt: '' }),
    'Listing reviewed by GreenFarm: Kale (removed). Reason: Not food.');
  assert.match(activityText({ _id: 'b', action: 'trust-changed', trusted: true, reason: 'Long record', createdAt: '' }), /now trusted.*Reason: Long record/);
  assert.match(activityText({ _id: 'c', action: 'trust-changed', trusted: false, createdAt: '' }), /reviewed again/);
});

test('order actions and progress follow the fulfilment rules', () => {
  assert.deepEqual(sellerActions('Order Placed'), ['Confirmed', 'Cancelled']);
  assert.deepEqual(sellerActions('Confirmed'), ['Packed', 'Cancelled']);
  assert.deepEqual(sellerActions('Packed'), ['Cancelled']);
  // Once a rider has it, or it's finished, the seller can't change it.
  for (const status of ['Assigned', 'Out for Delivery', 'Delivered', 'Cancelled']) assert.deepEqual(sellerActions(status), []);
  const states = (status: string, fulfilment: 'delivery' | 'pickup' = 'delivery', reached: string[] = []) =>
    progressSteps(status, fulfilment, reached).map(step => `${step.label}:${step.state}`);
  assert.deepEqual(states('Confirmed'), ['Placed:done', 'Confirmed:current', 'Ready for pickup:upcoming', 'With the rider:upcoming', 'Delivered:upcoming']);
  assert.deepEqual(states('Assigned'), ['Placed:done', 'Confirmed:done', 'Ready for pickup:done', 'With the rider:current', 'Delivered:upcoming']);
  assert.deepEqual(states('Delivered'), ['Placed:done', 'Confirmed:done', 'Ready for pickup:done', 'With the rider:done', 'Delivered:done']);
  assert.deepEqual(states('Packed', 'pickup'), ['Placed:done', 'Confirmed:done', 'Ready for pickup:current', 'Collected:upcoming']);
  assert.equal(sellerStatusLabel('Packed'), 'Ready for pickup');
  assert.equal(sellerStatusLabel('Out for Delivery'), 'Out for Delivery');
  assert.deepEqual(states('Cancelled', 'delivery', ['Order Placed', 'Confirmed', 'Cancelled']), ['Placed:done', 'Confirmed:done', 'Cancelled:current']);
  assert.equal(stageFromParam('needs-action'), 'needs-action');
  assert.equal(stageFromParam('lost'), 'all');
});

test('analytics bars are days, or weeks for the 90-day view', () => {
  const daily = Array.from({ length: 90 }, (_, index) => ({
    date: new Date(Date.UTC(2026, 8, 1) + index * 86_400_000).toISOString().slice(0, 10), orders: index % 2, sales: index % 2 ? 10.1 : 0,
  }));
  const weeks = salesBuckets(daily, 90);
  // 12 full weeks and a last bar of 6 days.
  assert.equal(weeks.length, 13);
  assert.equal(weeks[0].start, '2026-09-01T00:00:00.000Z');
  assert.equal(weeks[0].end, '2026-09-08T00:00:00.000Z');
  assert.deepEqual([weeks[0].orders, weeks[0].revenue], [3, 30.3]);
  assert.equal(weeks.at(-1)!.end, '2026-11-30T00:00:00.000Z');
  assert.equal(weeks.reduce((sum, week) => sum + week.orders, 0), 45);
  const days = salesBuckets(daily.slice(0, 7), 7);
  assert.equal(days.length, 7);
  assert.deepEqual([days[1].start, days[1].end, days[1].revenue], ['2026-09-02T00:00:00.000Z', '2026-09-03T00:00:00.000Z', 10.1]);
});

test('team access reads plainly, and older grants keep their narrower defaults', () => {
  assert.deepEqual(accessSummary({ role: 'owner' }), ['Everything, including the team']);
  assert.deepEqual(accessSummary({ role: 'manager', permissions: STAFF_ROLES.manager.permissions }), ['Products', 'Orders', 'Sales', 'Profile & settings']);
  // A manager granted before Phase 9 has no list: no sales figures and view-only orders, as on the server.
  assert.deepEqual(accessSummary({ role: 'manager' }), ['Products', 'Orders (view)', 'Profile & settings']);
  assert.deepEqual(accessSummary({ role: 'fulfilment' }), ['Orders (view)']);
  assert.deepEqual(accessSummary({ role: 'fulfilment', permissions: STAFF_ROLES.fulfilment.permissions }), ['Orders']);
  assert.deepEqual(accessSummary({ role: 'catalog', permissions: ['catalog:read'] }), ['Products (view)']);
  // No staff role can manage the team.
  for (const role of Object.values(STAFF_ROLES)) assert.equal(role.permissions.includes('members:invite'), false);
});
