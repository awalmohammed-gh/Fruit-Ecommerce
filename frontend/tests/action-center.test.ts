import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionLink, emptyText, metaLine, statusLabel, timeAgo, TASK_STATUSES, type ActionItem } from '../src/utils/actionCenter.ts';

const now = Date.parse('2026-12-21T12:00:00Z');
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

test('the three statuses and their names', () => {
  assert.deepEqual([...TASK_STATUSES], ['pending', 'in-progress', 'resolved']);
  assert.deepEqual(TASK_STATUSES.map((status) => statusLabel[status]), ['Pending', 'In progress', 'Attended to']);
});

test('an empty tab says so plainly', () => {
  assert.equal(emptyText('pending'), "You're all caught up. No pending tasks need your attention.");
  assert.equal(emptyText('in-progress'), 'Nothing is in progress right now.');
  assert.equal(emptyText('resolved', 7), 'Nothing was attended to in the last 7 days.');
});

test('times read as how long ago, and ahead for a future date', () => {
  assert.equal(timeAgo(ago(0), now), 'just now');
  assert.equal(timeAgo(ago(5), now), '5 min ago');
  assert.equal(timeAgo(ago(180), now), '3 h ago');
  assert.equal(timeAgo(ago(26 * 60), now), 'yesterday');
  assert.equal(timeAgo(ago(4 * 24 * 60), now), '4 days ago');
  assert.equal(timeAgo(ago(-120), now), 'in 2 h');
  assert.equal(timeAgo(ago(60 * 24 * 60), now), '22 Oct 2026');
  assert.equal(timeAgo('not a date', now), '');
});

test('seller links are joined to the workspace; full addresses stay as they are', () => {
  assert.equal(actionLink('orders/abc', '/seller/green%20acres'), '/seller/green%20acres/orders/abc');
  assert.equal(actionLink('inventory?stock=restock', '/seller/farm/'), '/seller/farm/inventory?stock=restock');
  assert.equal(actionLink('/admin/orders?stage=pending', '/seller/farm'), '/admin/orders?stage=pending');
  assert.equal(actionLink('/delivery-partner/deliveries/1'), '/delivery-partner/deliveries/1');
});

test('the line under an item: the record, when, and who handled it', () => {
  const item: ActionItem = { id: 'momo:1', kind: 'momo', status: 'resolved', urgent: false, title: 'Mobile money payment confirmed', description: 'Found on the statement.',
    reference: '#A1B2', at: ago(90), handledBy: 'finance@greenfarm.test' };
  assert.equal(metaLine(item, now), '#A1B2 · 2 h ago · by finance@greenfarm.test');
  const pending: ActionItem = { id: item.id, kind: item.kind, status: 'pending', urgent: false, title: 'Mobile money payment to check', description: item.description, reference: item.reference, at: item.at };
  assert.equal(metaLine(pending, now), '#A1B2 · 2 h ago');
});
