/** The phone's Account page and the side menu: the same pages on both, and every row opens a real page of the account. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { activeMobileTab } from '../src/components/navbar/navConfig.ts';
import { helpLink, settingsLinks, shoppingLinks, sidebarLinks } from '../src/components/settings/accountLinks.ts';
import { settingsSections } from '../src/utils/customerAccountRoutes.ts';

const phone = [...shoppingLinks, ...settingsLinks, helpLink].map(({ to }) => to);

test('phones and computers list the same account pages, each once', () => {
  assert.equal(new Set(phone).size, phone.length);
  assert.deepEqual([...phone].sort(), sidebarLinks.map(({ to }) => to).sort());
  for (const { key } of settingsSections) assert.ok(phone.includes(`/account/${key}`), key);
});

test('every row opens a page that exists, with a phone tab lit up', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  for (const to of phone) {
    assert.ok(to.startsWith('/account/') || app.includes(`<Route path="${to.slice(1)}" `), to);
    assert.equal(activeMobileTab(to, ''), to === '/wishlist' ? 'wishlist' : 'account', to);
  }
});

test('no two rows on the phone have the same name', () => {
  const names = [...shoppingLinks, ...settingsLinks, helpLink].map(({ label }) => label);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.every(Boolean));
});
