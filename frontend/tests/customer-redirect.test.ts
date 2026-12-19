import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CUSTOMER_HOME, customerDestination, signInReturnPath } from '../src/utils/customerRedirect.ts';

const origin = 'https://greenfarm.example';
Object.assign(globalThis, { window: { location: { origin } } });
const at = (address: string, state: unknown = null) => {
  const { pathname, search, hash } = new URL(address, origin);
  return { pathname, search, hash, state };
};

test('signing in returns to the page the link was on, with its filters and section', () => {
  for (const page of ['/', '/products?category=fruits&page=2', '/products/123#reviews', '/vendors/fresh-farm', '/cart', '/delivery-partner/apply']) {
    assert.equal(customerDestination(signInReturnPath(at(page))), page);
  }
});

test('the page to come back to survives the password pages', () => {
  assert.equal(signInReturnPath(at('/login?mode=signup', { from: '/deals' })), '/deals');
});

test('without a page to come back to, shoppers land on the home page, not their account settings', () => {
  assert.equal(CUSTOMER_HOME, '/');
  for (const page of ['/login', '/login?mode=signup', '/forgot-password', '/reset-password']) {
    assert.equal(customerDestination(signInReturnPath(at(page))), null);
  }
});

test('other sites and the admin and driver areas are never a destination', () => {
  for (const page of ['https://evil.example', '//evil.example', '/\\evil.example', '/admin/orders', '/delivery-partner/dashboard', '/delivery-partner/apply/x', undefined, 5]) {
    assert.equal(customerDestination(page), null);
  }
});
