// Seller Center Phase B: the guided application's form rules (src/utils/sellerApplicationForm.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyApplication, fieldStep, fileSize, firstIncompleteStep, ghanaRegions, slugFromName, stepErrors, usableSlug, validPhone,
} from '../src/utils/sellerApplicationForm.ts';

const complete = () => ({
  ...emptyApplication(),
  businessName: 'Volta Greens', slug: 'volta-greens', businessCategory: 'Vegetables',
  description: 'Leafy greens and peppers grown near Ho.', businessPhone: '024 123 4567',
  region: 'Volta', city: 'Ho', address: 'Plot 4, Bankoe Road',
});

test('the suggested shop address is a usable slug made from the business name', () => {
  assert.equal(slugFromName("Ama's Farm Shop"), 'amas-farm-shop');
  assert.equal(slugFromName('  Kofi & Sons — Fresh Produce!  '), 'kofi-sons-fresh-produce');
  assert.equal(slugFromName('Ébène Café'), 'ebene-cafe');
  assert.ok(slugFromName('x'.repeat(80)).length <= 60);
  assert.equal(usableSlug('volta-greens'), true);
  for (const slug of ['greenfarm', 'Volta', 'double--hyphen', '-start', 'end-', 'with space', 'x'.repeat(61)]) assert.equal(usableSlug(slug), false, slug);
});

test('each step lists what still needs attention, matching the server rules', () => {
  assert.deepEqual(stepErrors(2, complete()), {});
  assert.deepEqual(stepErrors(3, complete()), {});
  assert.deepEqual(stepErrors(1, emptyApplication()), {}, 'the account step has no fields');
  assert.deepEqual(stepErrors(4, emptyApplication()), {}, 'documents are optional');
  assert.deepEqual(Object.keys(stepErrors(2, emptyApplication())).sort(), ['businessCategory', 'businessName', 'businessPhone', 'description', 'slug']);
  assert.deepEqual(Object.keys(stepErrors(3, emptyApplication())).sort(), ['address', 'city', 'region']);

  assert.match(stepErrors(2, { ...complete(), description: 'Too short' }).description!, /at least 20/);
  assert.match(stepErrors(2, { ...complete(), slug: 'greenfarm' }).slug!, /belongs to GreenFarm/);
  assert.ok(stepErrors(2, { ...complete(), businessPhone: '12345' }).businessPhone);
  assert.ok(stepErrors(2, { ...complete(), whatsapp: 'call me' }).whatsapp);
  assert.equal(stepErrors(2, { ...complete(), whatsapp: '' }).whatsapp, undefined, 'WhatsApp is optional');
  assert.ok(stepErrors(3, { ...complete(), region: 'Atlantis' }).region);
  assert.equal(stepErrors(3, { ...complete(), digitalAddress: 'ga-123-4567' }).digitalAddress, undefined, 'case does not matter');
  assert.ok(stepErrors(3, { ...complete(), digitalAddress: '12345' }).digitalAddress);
  assert.ok(stepErrors(3, { ...complete(), city: 'x'.repeat(71) }).city);
});

test('phone numbers follow the server rule', () => {
  for (const value of ['024 123 4567', '+233 24 123 4567', '(030) 277-1234', '024.123.4567']) assert.equal(validPhone(value), true, value);
  for (const value of ['123456', '0241234567890123', '024-CALL-NOW', '']) assert.equal(validPhone(value), false, value);
});

test('submitting finds the first step with a problem', () => {
  assert.equal(firstIncompleteStep(complete()), null);
  assert.equal(firstIncompleteStep({ ...complete(), city: '' }), 3);
  assert.equal(firstIncompleteStep({ ...complete(), businessName: '', city: '' }), 2);
  assert.equal(fieldStep.city, 3);
  assert.equal(fieldStep.logo, 2);
});

test('helpers for the form', () => {
  assert.equal(ghanaRegions.length, 16);
  assert.equal(fileSize(500), '1 KB');
  assert.equal(fileSize(820 * 1024), '820 KB');
  assert.equal(fileSize(1.45 * 1024 * 1024), '1.4 MB');
});
