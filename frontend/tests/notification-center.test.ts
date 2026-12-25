/** The Notification Center's display rules: day groups, time labels and the button on each notice. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { adminAction, byDay, daysAgo, sellerAction, timeLabel } from '../src/components/notifications/center/inboxDisplay.ts';

const now = new Date(2026, 11, 25, 15, 0);
const at = (days: number, hour: number, minute = 0) => new Date(2026, 11, 25 - days, hour, minute).toISOString();

test('notices fall under Today, Yesterday and Earlier, and empty headings are left out', () => {
  const notices = [{ createdAt: at(0, 10, 24) }, { createdAt: at(1, 16, 18) }, { createdAt: at(1, 11, 7) }, { createdAt: at(4, 14, 14) }];
  assert.deepEqual(byDay(notices, now).map((group) => [group.label, group.notices.length]), [['Today', 1], ['Yesterday', 2], ['Earlier', 1]]);
  assert.deepEqual(byDay([{ createdAt: at(3, 9) }], now).map((group) => group.label), ['Earlier']);
  assert.deepEqual(byDay([], now), []);
  // Just after midnight is today; just before is yesterday.
  assert.equal(daysAgo(new Date(2026, 11, 25, 0, 1), now), 0);
  assert.equal(daysAgo(new Date(2026, 11, 24, 23, 59), now), 1);
});

test('times read like the picture: Today, Yesterday, days ago, then the date', () => {
  assert.equal(timeLabel(at(0, 10, 24), now), 'Today, 10:24 AM');
  assert.equal(timeLabel(at(1, 16, 18), now), 'Yesterday, 04:18 PM');
  assert.equal(timeLabel(at(4, 14, 14), now), '4 days ago, 02:14 PM');
  assert.equal(timeLabel(at(10, 9, 32), now), '15 Dec, 09:32 AM');
  assert.equal(timeLabel(new Date(2025, 5, 3, 8, 0).toISOString(), now), '3 Jun 2025, 08:00 AM');
});

const notice = (over: object) => ({ kind: 'system', type: 'vendor-money', link: '/seller/farm/overview', isRead: true, ...over });

test("a seller's notice gets a button that says where it goes, only inside the business's own pages", () => {
  assert.deepEqual(sellerAction(notice({ link: '/seller/farm/agreements', actionRequired: true, isRead: false }), 'farm'), { label: 'Review & Accept', to: '/seller/farm/agreements', primary: true });
  assert.equal(sellerAction(notice({ link: '/seller/farm/agreements' }), 'farm')!.label, 'Read agreement');
  assert.deepEqual(sellerAction(notice({ kind: 'orders', type: 'vendor-order', link: '/seller/farm/orders/abc', isRead: false }), 'farm'), { label: 'View order', to: '/seller/farm/orders/abc', primary: true });
  assert.equal(sellerAction(notice({ kind: 'orders', type: 'vendor-order', link: '/seller/farm/preorders/abc' }), 'farm')!.label, 'View order');
  assert.equal(sellerAction(notice({ kind: 'earnings', link: '/seller/farm/earnings' }), 'farm')!.label, 'Go to Earnings');
  assert.equal(sellerAction(notice({ kind: 'store', type: 'vendor-stock', link: '/seller/farm/products/1' }), 'farm')!.label, 'Update stock');
  assert.equal(sellerAction(notice({ kind: 'promotions', type: 'vendor-promotion', link: '/seller/farm/boosts#boost-history' }), 'farm')!.label, 'View boosts');
  // Another business's page, or a page outside Seller Center: no button.
  assert.equal(sellerAction(notice({ link: '/seller/other/orders/1' }), 'farm'), null);
  assert.equal(sellerAction(notice({ link: 'https://example.com/seller/farm/' }), 'farm'), null);
});

test("an administrator's notice opens pages of this site only", () => {
  assert.equal(adminAction(notice({ kind: 'deliveries', type: 'delivery-application', link: '/admin/delivery/applications' }))!.label, 'Review application');
  assert.equal(adminAction(notice({ kind: 'orders', type: 'new-order', link: '/admin/orders?search=1', isRead: false }))!.primary, true);
  assert.equal(adminAction(notice({ kind: 'stock', type: 'low-stock', link: '/admin/inventory/low-stock' }))!.label, 'Restock');
  assert.equal(adminAction(notice({ link: '//evil.example' })), null);
  assert.equal(adminAction(notice({ link: '' })), null);
});
