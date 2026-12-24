/** The rider's Profile page (src/utils/riderProfile.ts): checks before saving, and sending only what changed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { changedDetails, detailErrors, lastDigits } from '../src/utils/riderProfile.ts';

const saved = { phone: '0551234567', region: 'Ashanti', city: 'Kumasi', address: '7 Ring Road', digitalAddress: '', availability: 'weekdays' as const, emergencyContactName: 'Akosua', emergencyContactPhone: '0207654321' };

test('saved details have no mistakes, and an empty GPS address is fine', () => {
  assert.deepEqual(detailErrors(saved, ['phone', 'region', 'city', 'address', 'digitalAddress', 'availability', 'emergencyContactName', 'emergencyContactPhone']), {});
});

test('only the fields of the open card are checked', () => {
  const empty = { ...saved, phone: ' ', city: '', address: ' ' };
  assert.deepEqual(Object.keys(detailErrors(empty, ['city', 'address'])), ['city', 'address']);
  assert.deepEqual(Object.keys(detailErrors(empty, ['phone'])), ['phone']);
});

test('phone numbers need 7 to 15 digits and no letters', () => {
  for (const phone of ['12345', '055 abc 4567', '1234567890123456']) assert.equal(detailErrors({ ...saved, phone }, ['phone']).phone, 'Enter a valid phone number.');
  assert.deepEqual(detailErrors({ ...saved, phone: '+233 (55) 765-4321' }, ['phone']), {});
});

test("the emergency contact can't be the rider's own number, however it is typed", () => {
  assert.match(detailErrors({ ...saved, emergencyContactPhone: '+233 55 123 4567' }, ['emergencyContactPhone']).emergencyContactPhone!, /someone else/);
  assert.match(detailErrors({ ...saved, phone: '020 765 4321' }, ['phone']).phone!, /emergency contact/);
});

test('only what changed is sent, trimmed; the emergency contact goes as a pair', () => {
  assert.deepEqual(changedDetails(saved, { ...saved, city: ' Kumasi ' }), {});
  assert.deepEqual(changedDetails(saved, { ...saved, city: ' Tema ' }), { city: 'Tema' });
  assert.deepEqual(changedDetails(saved, { ...saved, emergencyContactName: 'Kofi' }), { emergencyContactName: 'Kofi', emergencyContactPhone: '0207654321' });
});

test('papers show only their last four characters', () => {
  assert.deepEqual([lastDigits('GHA-123456789-0'), lastDigits('55'), lastDigits('')], ['•••• 89-0', '55', '']);
});
