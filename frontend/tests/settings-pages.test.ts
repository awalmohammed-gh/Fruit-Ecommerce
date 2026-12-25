import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { heroAdverts, settingsMovedTo } from '../src/pages/admin/lib/settingsPages.ts';
import { DEFAULT_HERO_SLIDES, editableHero, shownSlides } from '../src/utils/heroSlides.ts';

const slide = (heading: string, highlight = '') => ({ ...DEFAULT_HERO_SLIDES[0]!, heading, highlight });
// What the server saves for a new shop (backend/config/siteDefaults.ts).
const starting = slide('Fresh Produce,', 'Better Living.');
const hero = { mode: 'single' as const, autoplaySeconds: 6, single: starting, slides: [] };

test('while nobody has saved a hero, the editor opens with exactly what shoppers see', () => {
  const editor = editableHero(hero);
  assert.equal(editor.mode, 'slider');
  assert.deepEqual(editor.slides, shownSlides([starting]));
  assert.equal(editor.autoplaySeconds, 6);
  // Choosing "Single hero" starts from the first slide, not from the picture nobody sees.
  assert.deepEqual(editor.single, DEFAULT_HERO_SLIDES[0]);
});

test('a hero the admin saved is what both show, and a hidden one stays hidden', () => {
  const own = [slide('Christmas hampers')];
  assert.deepEqual(shownSlides(own), own);
  assert.deepEqual(shownSlides([]), []);
  const single = { ...hero, single: own[0]! };
  assert.equal(editableHero(single), single);
  const hidden = { ...hero, single: { ...starting, active: false } };
  assert.equal(editableHero(hidden), hidden);
  const slider = { ...hero, mode: 'slider' as const, slides: own };
  assert.equal(editableHero(slider), slider);
});

test('the built-in slides can be saved as they are', () => {
  // The server's limits (backend/middleware/validateContent.ts).
  assert.ok(DEFAULT_HERO_SLIDES.length <= 6);
  for (const item of DEFAULT_HERO_SLIDES) {
    assert.ok(item.heading && item.heading.length <= 90 && item.label.length <= 60 && item.highlight.length <= 60 && item.description.length <= 240);
    assert.ok(item.primaryText.length <= 30 && item.secondaryText.length <= 30);
    assert.ok(existsSync(new URL(`../public${item.image}`, import.meta.url)), item.image);
  }
});

test('old settings addresses open the page their section moved to', () => {
  const settings = '/admin/settings', storefront = '/admin/storefront';
  assert.equal(settingsMovedTo(storefront, null), '/admin/settings?section=hero');
  assert.equal(settingsMovedTo(storefront, 'seo'), '/admin/settings?section=seo');
  assert.equal(settingsMovedTo(settings, 'general'), '/admin/settings?section=preferences');
  assert.equal(settingsMovedTo(settings, 'account'), '/admin/settings?section=profile');
  assert.equal(settingsMovedTo(settings, 'notifications'), '/admin/notifications?tab=send');
  for (const stays of [null, 'hero', 'security', 'alerts', 'preferences', 'https://example.com']) assert.equal(settingsMovedTo(settings, stays), null);
});

test('the hero lists only adverts that show there now or are booked, soonest first', () => {
  const advert = (id: string, state: 'running' | 'scheduled' | 'paused' | 'awaiting-payment', startsAt: string, place: 'home-banner' | 'category' = 'home-banner') => ({ id, state, startsAt, places: [place] });
  const list = heroAdverts([advert('later', 'scheduled', '2027-02-01'), advert('now', 'running', '2026-12-20'), advert('paused', 'paused', '2026-12-20'),
    advert('unpaid', 'awaiting-payment', '2026-12-20'), advert('elsewhere', 'running', '2026-12-20', 'category')]);
  assert.deepEqual(list.map(({ id }) => id), ['now', 'later']);
});
