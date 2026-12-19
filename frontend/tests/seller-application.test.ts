// Seller onboarding redesign: the onboarding form's rules (src/utils/sellerApplicationForm.ts). They mirror the
// server's rules (backend/services/sellerApplication.ts, tested in backend/tests/seller-application.test.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REVIEW_STEP, SUBMITTED_MESSAGE, fileProblem, fileSize, ghanaRegions, maskIdentifier, needsCertificate, needsMemberCount, sections, slugFromName,
  followsName, slugInput, stepAllowed, stepOf, steps, usableSlug, validPhone, validateAccount, validateAgreements, validateBusiness, validateCategories, validateLocation,
  validateVerification,
} from '../src/utils/sellerApplicationForm.ts';

const business = () => ({
  name: 'Volta Greens', slug: 'volta-greens', type: 'individual', description: 'Leafy greens and peppers grown near Ho.',
  registrationStatus: 'not_registered', registrationNumber: '', tin: '', memberCount: '',
});
const location = () => ({
  country: 'GH', region: 'Volta', city: 'Ho', address: 'Plot 4, Bankoe Road', digitalAddress: '', operationType: 'farm', pickupNotes: '',
  businessPhone: '024 123 4567', whatsapp: '024 123 4567', businessEmail: 'hello@voltagreens.com', alternativePhone: '',
});
const verification = () => ({ legalName: 'Ama Mensah', idType: 'ghana_card', idNumber: 'GHA-123456789-0' });

test('seven steps: six sections and the review', () => {
  assert.equal(REVIEW_STEP, 7);
  assert.equal(steps.length, 7);
  assert.deepEqual(sections, ['account', 'business', 'location', 'categories', 'verification', 'agreements']);
  assert.equal(stepOf('verification'), 5);
  assert.equal(steps[REVIEW_STEP - 1]!.section, 'review');
});

test('the suggested shop address is a usable slug made from the business name', () => {
  assert.equal(slugFromName("Ama's Farm Shop"), 'amas-farm-shop');
  assert.equal(slugFromName('  Kofi & Sons — Fresh Produce!  '), 'kofi-sons-fresh-produce');
  assert.equal(slugFromName('Ébène Café'), 'ebene-cafe');
  assert.ok(slugFromName('x'.repeat(80)).length <= 60);
  assert.equal(usableSlug('volta-greens'), true);
  for (const slug of ['greenfarm', 'Volta', 'double--hyphen', '-start', 'end-', 'with space', 'x'.repeat(61)]) assert.equal(usableSlug(slug), false, slug);
});

test('the shop address is tidied as it is typed and follows the business name until the seller types their own', () => {
  assert.equal(slugInput('Ama\'s Farm Shop'), 'amas-farm-shop');
  assert.equal(slugInput('Kofi & Sons '), 'kofi-sons-', 'a hyphen at the end stays so the next word can be typed');
  assert.equal(slugInput('--Café__Ho'), 'cafe-ho');
  assert.ok(slugInput('x'.repeat(80)).length <= 60);
  assert.equal(followsName('', 'Volta Greens'), true);
  assert.equal(followsName('volta-greens', 'Volta Greens'), true);
  assert.equal(followsName('volta-greens-2', 'Volta Greens'), true, 'GreenFarm\'s suggestion when the address was taken');
  assert.equal(followsName('volta-greens-ho', 'Volta Greens'), false);
  assert.equal(followsName('my-own-shop', 'Volta Greens'), false);
  assert.equal(validateBusiness({ ...business(), slug: 'volta-greens-' }).slug, undefined, 'a trailing hyphen is dropped');
  assert.ok(validateBusiness({ ...business(), slug: '' }).slug);
});

test('account: name, phone, and a confirmed email', () => {
  assert.deepEqual(validateAccount({ fullName: 'Ama Mensah', phone: '024 123 4567' }, true), {});
  assert.deepEqual(Object.keys(validateAccount({ fullName: '', phone: '' }, false)).sort(), ['email', 'fullName', 'phone']);
  assert.ok(validateAccount({ fullName: 'Ama', phone: 'call me' }, true).phone);
});

test('business: type decides registration, member count and certificate rules', () => {
  assert.deepEqual(validateBusiness(business()), {});
  assert.deepEqual(Object.keys(validateBusiness({ ...business(), name: '', slug: '', type: '', description: '', registrationStatus: '' })).sort(),
    ['description', 'name', 'registrationStatus', 'slug', 'type']);
  assert.match(validateBusiness({ ...business(), description: 'Too short' }).description!, /at least 20/);
  assert.match(validateBusiness({ ...business(), slug: 'greenfarm' }).slug!, /belongs to GreenFarm/);
  assert.ok(validateBusiness({ ...business(), type: 'registered_company', registrationStatus: 'in_progress' }).registrationStatus);
  assert.ok(validateBusiness({ ...business(), registrationStatus: 'registered' }).registrationNumber, 'registered needs a number');
  assert.deepEqual(validateBusiness({ ...business(), registrationStatus: 'registered', registrationNumber: 'CS123456789' }), {});
  assert.ok(validateBusiness({ ...business(), type: 'partnership', memberCount: '1' }).memberCount);
  assert.deepEqual(validateBusiness({ ...business(), type: 'cooperative', memberCount: '25' }), {});
  assert.equal(needsMemberCount('partnership'), true);
  assert.equal(needsMemberCount('sole_proprietorship'), false);
  assert.ok(validateBusiness({ ...business(), tin: '12345' }).tin);
  assert.deepEqual(validateBusiness({ ...business(), tin: 'P0012345678' }), {});
  assert.deepEqual(validateBusiness({ ...business(), tin: 'gha-123456789-0' }), {}, 'case does not matter');
});

test('address and contact: Ghana regions, GhanaPost format and the contact details', () => {
  assert.deepEqual(validateLocation(location()), {});
  assert.ok(validateLocation({ ...location(), region: '' }).region);
  assert.equal(validateLocation({ ...location(), digitalAddress: 'ga-123-4567' }).digitalAddress, undefined, 'case does not matter');
  assert.ok(validateLocation({ ...location(), digitalAddress: '12345' }).digitalAddress);
  assert.ok(validateLocation({ ...location(), operationType: '' }).operationType);
  assert.ok(validateLocation({ ...location(), businessEmail: 'not-an-email' }).businessEmail);
  assert.ok(validateLocation({ ...location(), whatsapp: '' }).whatsapp, 'WhatsApp is required');
  assert.equal(validateLocation({ ...location(), alternativePhone: '' }).alternativePhone, undefined, 'another phone is optional');
});

test('categories: one main category and at most 10 more', () => {
  assert.deepEqual(validateCategories({ primary: 'vegetables', additional: ['fruits'] }), {});
  assert.ok(validateCategories({ primary: '', additional: [] }).primary);
  assert.ok(validateCategories({ primary: 'vegetables', additional: Array.from({ length: 11 }, (_, index) => `c${index}`) }).additional);
});

test('verification: ID details and the front of the ID; the certificate only for registered businesses that need it', () => {
  assert.deepEqual(validateVerification(verification(), ['id-front'], business()), {});
  assert.ok(validateVerification(verification(), [], business())['id-front']);
  assert.ok(validateVerification({ ...verification(), idNumber: '123' }, ['id-front'], business()).idNumber);
  assert.deepEqual(validateVerification({ ...verification(), idNumber: ' gha-123456789-0 ' }, ['id-front'], business()), {}, 'spaces and case are forgiven');
  assert.deepEqual(validateVerification({ legalName: 'Ama Mensah', idType: 'passport', idNumber: 'G1234567' }, ['id-front'], business()), {});
  const company = { type: 'registered_company', registrationStatus: 'registered' };
  assert.ok(validateVerification(verification(), ['id-front'], company)['business-certificate']);
  assert.deepEqual(validateVerification(verification(), ['id-front', 'business-certificate'], company), {});
  assert.equal(needsCertificate('sole_proprietorship', 'registered'), false, 'optional for sole proprietors');
  assert.equal(needsCertificate('cooperative', 'in_progress'), false);
  assert.equal(needsCertificate('partnership', 'registered'), true);
});

test('agreements: every one must be accepted', () => {
  assert.deepEqual(validateAgreements(['a', 'b'], ['a', 'b']), {});
  assert.ok(validateAgreements(['a'], ['a', 'b']).agreements);
});

test('which steps the step list may open', () => {
  const draft = { status: 'draft', nextStep: 3, editableSections: [...sections] };
  assert.equal(stepAllowed(3, draft), true);
  assert.equal(stepAllowed(4, draft), false, 'no skipping past the first unfinished step');
  assert.equal(stepAllowed(REVIEW_STEP, { ...draft, nextStep: REVIEW_STEP }), true);
  const changes = { status: 'changes_requested', nextStep: REVIEW_STEP, editableSections: ['location'] };
  assert.equal(stepAllowed(3, changes), true);
  assert.equal(stepAllowed(2, changes), false, 'only the sections GreenFarm flagged');
  assert.equal(stepAllowed(REVIEW_STEP, changes), true);
  assert.equal(stepAllowed(1, { status: 'pending', nextStep: REVIEW_STEP, editableSections: [] }), false);
});

test('helpers for the form', () => {
  assert.equal(ghanaRegions.length, 16);
  assert.equal(fileSize(500), '1 KB');
  assert.equal(fileSize(820 * 1024), '820 KB');
  assert.equal(fileSize(1.45 * 1024 * 1024), '1.4 MB');
  assert.equal(maskIdentifier('GHA-123456789-0'), '•••••••••••89-0');
  assert.equal(maskIdentifier(''), '');
  assert.equal(fileProblem({ type: 'image/gif', size: 10 }, ['image/png'], 100, 'PNG'), 'Choose a PNG file');
  assert.match(fileProblem({ type: 'image/png', size: 6 * 1024 * 1024 }, ['image/png'], 5 * 1024 * 1024, 'PNG'), /5\.0 MB or smaller/);
  assert.equal(fileProblem({ type: 'image/png', size: 10 }, ['image/png'], 100, 'PNG'), '');
  for (const value of ['024 123 4567', '+233 24 123 4567', '(030) 277-1234']) assert.equal(validPhone(value), true, value);
  for (const value of ['123456', '0241234567890123', '024-CALL-NOW', '']) assert.equal(validPhone(value), false, value);
  assert.match(SUBMITTED_MESSAGE, /^Thank you for applying to become a GreenFarm seller\. Your application has been submitted successfully\. Our team will review your information and notify you once a decision has been made\.$/);
});
