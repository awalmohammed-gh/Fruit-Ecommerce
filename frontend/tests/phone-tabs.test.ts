/** Which bottom tab a page lights up on phones (components/navbar/navConfig.ts activeMobileTab). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { activeMobileTab } from '../src/components/navbar/navConfig.ts';

test('each page lights up its own tab, and products or stores none', () => {
  const tabs: [string, string][] = [['/', 'home'], ['/cart', 'cart'], ['/checkout', 'cart'], ['/checkout/lake-farm', 'cart'], ['/categories', 'categories'], ['/wishlist', 'wishlist'],
    ['/account/profile', 'account'], ['/my-orders/1', 'account'], ['/my-address', 'account'], ['/following', 'account'], ['/notifications', 'account']];
  for (const [path, tab] of tabs) assert.equal(activeMobileTab(path), tab, path);
  for (const path of ['/products', '/products/rice', '/vendors', '/deals', '/cartoon', '/accounts']) assert.ok(!activeMobileTab(path), path);
});
