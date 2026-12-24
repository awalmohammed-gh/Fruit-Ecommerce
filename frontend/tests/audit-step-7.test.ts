/**
 * Audit step 7 (2026-12-24), the storefront: page titles and tracking codes (utils/pageMetadata.ts), the benefits read
 * from a product's description (utils/descriptionPoints.ts), and when a page whose code didn't download may start the
 * site again (utils/pageReload.ts).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { catalogFilterKeys } from '../src/utils/catalogFilters.ts';
import { descriptionPoints } from '../src/utils/descriptionPoints.ts';
import { metadataPath, privateTitle } from '../src/utils/pageMetadata.ts';
import { mayReload } from '../src/utils/pageReload.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('checkout with one seller has its own title, like checkout with all of them', () => {
  assert.equal(privateTitle('/checkout'), 'Checkout');
  assert.equal(privateTitle('/checkout/accra-fresh'), 'Checkout');
  assert.equal(privateTitle('/products'), undefined);
  // The one public delivery partner page is described by the server.
  assert.equal(privateTitle('/delivery-partner/apply'), undefined);
  assert.equal(privateTitle('/delivery-partner/login'), 'Delivery partner');
});

test('every page that needs a customer account has a title of its own', () => {
  const source = read('../src/App.tsx');
  const start = source.indexOf('<Route element={<CustomerRoute />}>');
  const pages = [...source.slice(start, source.indexOf('path="*"', start)).matchAll(/<Route path="([^"]+)"/g)]
    .map((match) => `/${match[1]!.replace(/:\w+/g, 'some-thing')}`);
  assert.ok(pages.length > 8, 'the routes were found');
  for (const path of pages) assert.ok(privateTitle(path), `${path} has no title`);
});

test('a tracking code is not a filter', () => {
  assert.equal(metadataPath('/products', '?fbclid=abc&utm_source=whatsapp'), '/products');
  assert.equal(metadataPath('/category/fresh-fruits', '?page=2&gclid=x'), '/category/fresh-fruits?page=2');
  assert.equal(metadataPath('/products', '?sort=price_asc'), '/products?filtered=1');
  assert.equal(metadataPath('/products', '?category=snacks'), '/products?category=snacks');
  assert.equal(metadataPath('/search', '?q=rice&sort=name'), '/search?q=rice');
  for (const key of catalogFilterKeys) assert.match(metadataPath('/category/snacks', `?${key}=1`), /filtered=1$/, key);
});

test('the server knows the same filters', () => {
  const line = /LIST_FILTERS = new Set\(\[([^\]]+)\]/.exec(read('../../backend/services/seo.ts'))?.[1] ?? '';
  const known = [...line.matchAll(/'([^']+)'/g)].map((match) => match[1]!);
  for (const key of [...catalogFilterKeys, 'sort', 'q', 'filtered']) assert.ok(known.includes(key), `${key} is missing from backend/services/seo.ts`);
});

test('a list of points becomes key benefits; ordinary sentences are left alone', () => {
  assert.deepEqual(descriptionPoints('Sweet and crunchy, good for eyesight, Rich in Vitamin A.'), ['Sweet and crunchy', 'Good for eyesight', 'Rich in Vitamin A']);
  // A number is never cut in two.
  assert.deepEqual(descriptionPoints('About 1,000 g, washed, ready to cook'), ['About 1,000 g', 'Washed', 'Ready to cook']);
  for (const words of [
    'Fresh tomatoes from Techiman, Bono East',
    'Fresh tomatoes from Techiman, Bono East. A crate holds about 1,000 pieces, picked by Kofi, Ama and Yaw.',
    'Washed, sorted, packed\nKeep in a cool place',
    'Rice', '',
  ]) assert.deepEqual(descriptionPoints(words), [], words);
  // The same point twice is shown once.
  assert.deepEqual(descriptionPoints('Fresh, sweet, fresh, juicy'), ['Fresh', 'Sweet', 'Juicy']);
});

test('a page that did not download starts the site again once, never in a loop and never without a connection', () => {
  const now = 1_000_000;
  assert.equal(mayReload(null, now, true), true);
  assert.equal(mayReload(String(now - 5_000), now, true), false, 'it was just tried');
  assert.equal(mayReload(String(now - 10 * 60_000), now, true), true, 'a later release');
  assert.equal(mayReload(null, now, false), false, 'offline: the message with its button instead');
});
