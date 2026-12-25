/**
 * When GreenFarm asks someone to turn notifications on (src/pwa/pushQuestion.ts): whose page it is, the pages where it
 * keeps quiet, and that "Not now" and turning off are respected.
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { askLater, asksHere, mayAsk, NOT_NOW_DAYS, placeAccount, pushPlace, TURNED_OFF_DAYS } from '../src/pwa/pushQuestion.ts';
import { savePushMemory } from '../src/pwa/pushMemory.ts';

const DAY = 86_400_000, now = Date.parse('2026-12-25T10:00:00Z');
const browser = globalThis as { localStorage?: unknown };
beforeEach(() => {
  const saved = new Map<string, string>();
  browser.localStorage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value), removeItem: (key: string) => saved.delete(key) };
});
afterEach(() => { delete browser.localStorage; });

test('each area asks its own account, about its own notices', () => {
  const asked = (page: string) => [pushPlace(page), placeAccount(pushPlace(page))];
  assert.deepEqual(asked('/'), ['shopping', 'customer']);
  assert.deepEqual(asked('/seller/hill-farm/overview'), ['business', 'customer'], 'a seller works from a customer account');
  assert.deepEqual(asked('/delivery-partner/dashboard'), ['delivery', 'partner']);
  assert.deepEqual(asked('/admin/dashboard'), ['admin', 'admin']);
  assert.deepEqual(asked('/sellers'), ['shopping', 'customer']);
});

test('it never asks where someone is paying, signing in, filling in a form or finishing a delivery', () => {
  for (const page of ['/checkout', '/login', '/account/notifications', '/seller/hill-farm/products/new', '/seller/hill-farm/settings', '/admin/products/new', '/admin/settings', '/delivery-partner/login', '/delivery-partner/deliveries/abc'])
    assert.equal(asksHere(page), false, page);
  for (const page of ['/', '/my-orders', '/seller/hill-farm/overview', '/admin/dashboard', '/delivery-partner/dashboard']) assert.equal(asksHere(page), true, page);
});

test('"Not now" waits a week, and turning off a year, for that account only', () => {
  assert.equal(mayAsk('customer', now), true, 'a first visit');
  askLater('customer', NOT_NOW_DAYS, now);
  assert.equal(mayAsk('customer', now + 6 * DAY), false);
  assert.equal(mayAsk('customer', now + 7 * DAY), true);
  assert.equal(mayAsk('partner', now), true, 'the rider account on the same phone was not asked yet');
  askLater('partner', TURNED_OFF_DAYS, now);
  assert.equal(mayAsk('partner', now + 300 * DAY), false);
});

test('someone who has notifications on is not asked, and a browser without storage still works', () => {
  savePushMemory({ accounts: ['customer'], endpoint: 'https://push.example/1', checkedAt: now });
  assert.equal(mayAsk('customer', now), false);
  assert.equal(mayAsk('partner', now), true);
  browser.localStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  askLater('customer', NOT_NOW_DAYS, now);
  assert.equal(mayAsk('customer', now), true);
});
