import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminBadgeViews, compactCount, riderBadgeView, sellerBadgeViews, type AdminStatCounts } from '../src/utils/navBadges.ts';

const noStats: AdminStatCounts = { needsRestock: 0, outOfStock: 0, listingsInReview: 0, listingsReported: 0, pendingApplications: 0 };

test('large counts stay short in the sidebar', () => {
  assert.equal(compactCount(1), '1');
  assert.equal(compactCount(99), '99');
  assert.equal(compactCount(100), '99+');
});

test('a zero, missing or unknown count shows no badge', () => {
  assert.deepEqual(adminBadgeViews(null, null), {});
  assert.deepEqual(adminBadgeViews({}, noStats), {});
  assert.deepEqual(adminBadgeViews({ needsRider: 0, ordersToConfirm: 0, vendorApplications: { waiting: 0, inReview: 0 }, riderPayments: { toCheck: 0, problems: 0, missing: 0 } }, noStats), {});
  assert.deepEqual(sellerBadgeViews(null, '/seller/farm'), {});
  assert.deepEqual(sellerBadgeViews({ orders: 0, latePreorders: 0, restock: { low: 0, out: 0 } }, '/seller/farm'), {});
  assert.equal(riderBadgeView(null), undefined);
  assert.equal(riderBadgeView({ toAccept: 0 }), undefined);
});

test('an operator sees only the badges the server sent for their duties', () => {
  // A delivery operator's answer has needsRider only; the catalogue counts are absent.
  const views = adminBadgeViews({ needsRider: 2 }, null);
  assert.deepEqual(Object.keys(views), ['needsRider']);
  assert.deepEqual(views.needsRider, { count: 2, urgent: true, label: '2 orders waiting for a rider', to: '/admin/delivery/assignments?status=waiting' });
});

test('admin badges: meaning, urgency and the filtered page each opens', () => {
  const views = adminBadgeViews(
    { vendorApplications: { waiting: 1, inReview: 2 }, ordersToConfirm: 1, riderPayments: { toCheck: 2, problems: 0, missing: 0 } },
    { needsRestock: 3, outOfStock: 0, listingsInReview: 0, listingsReported: 1, pendingApplications: 4 },
  );
  assert.deepEqual(views.vendorApplications, { count: 3, urgent: false, label: '3 vendor applications waiting for a decision, 2 being reviewed', to: '/admin/seller-applications?status=pending' });
  assert.deepEqual(views.ordersToConfirm, { count: 1, urgent: false, label: '1 GreenFarm order to confirm or pack', to: '/admin/orders?stage=pending&store=greenfarm' });
  assert.equal(views.riderPayments?.urgent, false, 'payments to check are waiting work, not a problem');
  assert.equal(views.riderPayments?.to, '/admin/delivery/cash?tab=mobile-money');
  assert.equal(views.lowStock?.urgent, false);
  assert.equal(views.lowStock?.label, '3 products need restocking');
  assert.equal(views.listingsToCheck?.to, '/admin/marketplace/products?state=reported', 'only reported listings: open that tab');
  assert.equal(views.pendingApplications?.to, '/admin/delivery/applications?status=Pending');
});

test('brand adverts: approving comes first, then requests; payments to confirm open Finance', () => {
  const both = adminBadgeViews({ brandAdverts: { enquiries: 2, toApprove: 1 }, brandPayments: 1 }, null);
  assert.deepEqual(both.brandAdverts, { count: 3, urgent: false, label: '1 brand advert to approve, 2 new requests from brands', to: '/admin/marketplace/brands?show=submitted' });
  assert.deepEqual(both.brandPayments, { count: 1, urgent: false, label: '1 brand payment not in yet', to: '/admin/finance/brand-payments' });
  assert.deepEqual(adminBadgeViews({ withdrawals: 2 }, null).withdrawals, { count: 2, urgent: false, label: '2 sellers asked for their money', to: '/admin/finance/sellers' });
  assert.equal(adminBadgeViews({ brandAdverts: { enquiries: 1, toApprove: 0 } }, null).brandAdverts?.to, '/admin/marketplace/brands?tab=enquiries');
  assert.deepEqual(adminBadgeViews({ brandAdverts: { enquiries: 0, toApprove: 0 }, brandPayments: 0 }, null), {});
});

test('second approvals: payments join the withdrawals on Pay Sellers, refund charges get their own badge', () => {
  const both = adminBadgeViews({ withdrawals: 1, approvals: { payouts: 2, refunds: 1 } }, null);
  assert.deepEqual(both.withdrawals, { count: 3, urgent: false, label: '1 seller asked for their money, 2 payments to approve', to: '/admin/finance/sellers' });
  assert.deepEqual(both.refundApprovals, { count: 1, urgent: false, label: '1 refund charge to approve', to: '/admin/finance/refunds' });
  assert.equal(adminBadgeViews({ withdrawals: 0, approvals: { payouts: 1, refunds: 0 } }, null).withdrawals?.to, '/admin/finance/sellers?tab=payments');
  assert.deepEqual(adminBadgeViews({ withdrawals: 0, approvals: { payouts: 0, refunds: 0 } }, null), {});
});

test('admin badges turn amber for problems: sold out stock, payments not found, cash missing', () => {
  const sold = adminBadgeViews(null, { ...noStats, needsRestock: 3, outOfStock: 2 });
  assert.deepEqual(sold.lowStock, { count: 3, urgent: true, label: '3 products need restocking, 2 sold out' });
  const missing = adminBadgeViews({ riderPayments: { toCheck: 0, problems: 0, missing: 1 } }, null);
  assert.deepEqual(missing.riderPayments, { count: 1, urgent: true, label: '1 rider payment task: 1 hand-in with cash missing', to: '/admin/delivery/cash?tab=missing' });
  const notFound = adminBadgeViews({ riderPayments: { toCheck: 1, problems: 1, missing: 0 } }, null);
  assert.equal(notFound.riderPayments?.urgent, true);
  assert.equal(notFound.riderPayments?.label, '2 rider payment tasks: 1 mobile money payment to check 1 payment not found');
  const reviewing = adminBadgeViews({ vendorApplications: { waiting: 0, inReview: 1 } }, null);
  assert.equal(reviewing.vendorApplications?.to, '/admin/seller-applications?status=under_review', 'nothing new: open the ones being reviewed');
});

test('seller badges: by menu icon, with the business address and its filters', () => {
  const views = sellerBadgeViews({ orders: 2, latePreorders: 1, restock: { low: 1, out: 0 } }, '/seller/green%20acres');
  assert.deepEqual(views.orders, { count: 2, urgent: false, label: '2 orders to confirm or pack', to: '/seller/green%20acres/orders?stage=needs-action' });
  assert.deepEqual(views.preorders, { count: 1, urgent: true, label: '1 pre-order late: record the goods or change the date', to: '/seller/green%20acres/preorders' });
  assert.deepEqual(views.inventory, { count: 1, urgent: false, label: '1 product needs restocking', to: '/seller/green%20acres/inventory?stock=restock' });
  assert.equal(sellerBadgeViews({ restock: { low: 0, out: 1 } }, '/seller/x').inventory?.urgent, true);
  // A catalogue-only member's answer has restock alone.
  assert.deepEqual(Object.keys(sellerBadgeViews({ restock: { low: 2, out: 0 } }, '/seller/x')), ['inventory']);
});

test('rider badge: deliveries to accept, opening the list on that tab', () => {
  assert.deepEqual(riderBadgeView({ toAccept: 1 }), { count: 1, urgent: false, label: '1 new delivery to accept', to: '/delivery-partner/deliveries?show=to-accept' });
  assert.equal(riderBadgeView({ toAccept: 3 })?.label, '3 new deliveries to accept');
});
