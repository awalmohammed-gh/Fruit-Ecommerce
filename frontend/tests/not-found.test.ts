/**
 * vercel.json lists the store's real pages; every other address gets dist/404.html with a real 404 status. These
 * tests keep that list the same as the routes in App.tsx, so a new page can't be forgotten.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { settingsSections } from '../src/utils/customerAccountRoutes.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const rewrites = (JSON.parse(read('../../vercel.json')) as { services: { frontend: { rewrites: { source: string; destination: string }[] } } }).services.frontend.rewrites;
const listed = (path: string) => path === '/' || rewrites.some(({ source }) => new RegExp(`^${source}$`).test(path));

test('every page in App.tsx is in the page list', () => {
  const source = read('../src/App.tsx');
  // Child routes of the admin, seller and delivery partner areas are relative; their areas are listed as a whole.
  const areas = source.slice(source.indexOf('path="/seller/:slug"'));
  const pages = [...source.slice(0, source.indexOf('path="/seller/:slug"')).matchAll(/<Route path="([^"]+)"/g), ...areas.matchAll(/<Route path="(\/[^"]+)"/g)]
    .map((match) => match[1]!).filter((path) => path !== '/' && path !== '*' && path !== '/:entry')
    .map((path) => `/${path.replace(/^\//, '').replace(/:\w+/g, 'some-thing').replace(/\*$/, 'page')}`);
  assert.ok(pages.length > 30, 'the routes were found');
  for (const path of [...pages, ...settingsSections.map(({ key }) => `/account/${key}`), '/seller/shop/orders/1', '/admin/dashboard', '/delivery-partner/deliveries/1']) {
    assert.ok(listed(path), `${path} is missing from vercel.json`);
    assert.ok(listed(`${path}/`), `${path}/ is missing from vercel.json`);
  }
});

test('addresses that are not pages are left to the 404 page', () => {
  for (const path of ['/no-such-page', '/productsx', '/login/x', '/category', '/products/a/b', '/account/x', '/sell/x', '/wp-login.php', '/a/b/c', '/assets/old-file.js']) {
    assert.ok(!listed(path), path);
  }
});

test('the secret admin address gets the same answer as any unknown address', () => {
  // A one-segment address the list doesn't know: nothing in vercel.json may single it out.
  assert.ok(rewrites.every(({ destination }) => destination === '/index.html'));
  assert.doesNotMatch(read('../../vercel.json'), /ADMIN_LOGIN_PATH|entry\/|secret/i);
});
