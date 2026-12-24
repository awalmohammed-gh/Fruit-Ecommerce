/** The installed app on phones: the phone's own bars match the app's edges, and a page never traps a swipe. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test("the phone's bars, the search strip and the bottom tabs share one colour", () => {
  const frame = /--gf-frame: (#[0-9a-f]{6});/.exec(read('../src/index.css'))?.[1];
  assert.ok(frame);
  for (const page of ['../index.html', '../public/offline.html']) assert.match(read(page), new RegExp(`name="theme-color" content="${frame}"`), page);
  assert.match(read('../../backend/controllers/seoController.ts'), new RegExp(`APP_THEME_COLOR = '${frame}'`));
  assert.match(read('../src/components/navbar/mobileNavigation.css'), /\.store-mobile-nav \{[^}]*background: var\(--gf-frame\)/);
  assert.match(read('../src/layout/navbar.css'), /\[data-mobile-navigation\] \.nav-search-row\{[^}]*background:var\(--gf-frame\)/);
});

test('the notifications page scrolls: its list is no scroll box of its own', () => {
  const list = /\.page \.list \{([^}]*)\}/.exec(read('../src/components/notifications/notifications.module.css'))?.[1] ?? '';
  assert.match(list, /overflow: visible/);
  assert.match(list, /overscroll-behavior: auto/);
});
