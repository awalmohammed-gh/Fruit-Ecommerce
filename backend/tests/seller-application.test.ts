/**
 * Seller Center Phase B: the guided seller application, through the real API and a temporary MongoDB replica set.
 * Covers saved drafts (one per account, never visible to anyone else), the shop address check, logo and private
 * verification document uploads (Cloudinary is replaced by a stand-in), and submitting: the full checks, the terms,
 * documents copied from the applicant's own draft into the private registry data, the draft removed, and no second
 * application.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Writable } from 'node:stream';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import cloudinary from '../config/cloudinary.js';
import { connectDatabase } from '../config/database.js';
import { SELLER_TERMS_VERSION } from '../config/sellerTerms.js';
import SellerApplicationDraft from '../models/SellerApplicationDraft.js';
import Vendor from '../models/Vendor.js';
import VendorMembership from '../models/VendorMembership.js';
import { browser } from './agent.js';

const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: { email: 'platform@example.test', password: 'Admin-phaseb-123' } });
const headers = { 'X-GreenFarm-Request': 'true' };
const applicant = browser(app);
const other = browser(app);
const visitor = browser(app);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.alloc(48, 1)]);
const pdf = Buffer.from('%PDF-1.7\n% test document\n');
const application = {
  businessName: 'Volta Greens', slug: 'volta-greens', businessCategory: 'Produce',
  description: 'Leafy greens and peppers grown near Ho.', businessPhone: '+233 24 123 4567', whatsapp: '0241234567',
  registrationNumber: 'BN123456789', region: 'Volta', city: 'Ho', address: 'Plot 4, Bankoe Road',
  digitalAddress: 'vh-0123-4567', pickupNotes: 'Call when you reach the blue gate.', acceptTerms: true,
};
let db: MongoMemoryReplSet | undefined;
let applicantId: string;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await connectDatabase(db.getUri('greenfarm_seller_application'));
  async function register(agent: typeof applicant, name: string) {
    const { body } = await agent.post('/api/auth/register').set(headers)
      .send({ fullName: `${name} Account`, email: `${name}@example.test`, password: 'Test-phaseb-123' }).expect(201);
    return body.user._id as string;
  }
  applicantId = await register(applicant, 'applicant');
  await register(other, 'other');
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });

/** Stands in for Cloudinary: records each upload's options and each deletion. */
function fakeCloudinary(t: { mock: typeof test.mock }) {
  const uploads: Record<string, unknown>[] = [];
  const deleted: string[] = [];
  t.mock.method(cloudinary, 'config', () => ({ cloud_name: 'test-only' }));
  t.mock.method(cloudinary.uploader, 'upload_stream', (...args: unknown[]) => {
    const options = args[0] as Record<string, unknown>;
    const done = args.at(-1) as (error: null, result: { public_id: string; secure_url: string }) => void;
    uploads.push(options);
    const publicId = `${options.folder}/${options.public_id ?? 'logo'}-${uploads.length}`;
    return new Writable({
      write(_chunk, _encoding, callback) { callback(); },
      final(callback) { done(null, { public_id: publicId, secure_url: `https://res.example.test/${publicId}.png` }); callback(); },
    });
  });
  t.mock.method(cloudinary.uploader, 'destroy', async (publicId: string) => { deleted.push(publicId); return { result: 'ok' }; });
  return { uploads, deleted };
}

test('drafts are saved per account, checked for length only, and private to their owner', async () => {
  await visitor.get('/api/vendors/application/draft').expect(401);
  assert.deepEqual((await applicant.get('/api/vendors/application/draft').expect(200)).body, { draft: null, application: null });

  await applicant.put('/api/vendors/application/draft').set(headers).send({ step: 9 }).expect(400);
  await applicant.put('/api/vendors/application/draft').set(headers).send({ region: 'Atlantis' }).expect(400);
  await applicant.put('/api/vendors/application/draft').set(headers).send({ businessName: 'x'.repeat(121) }).expect(400);
  const saved = (await applicant.put('/api/vendors/application/draft').set(headers).send({
    step: 2, businessName: '  Volta Greens ', slug: 'Volta-Greens', businessPhone: '024', userId: new mongoose.Types.ObjectId(), status: 'approved',
  }).expect(200)).body.draft;
  assert.equal(saved.step, 2);
  assert.equal(saved.data.businessName, 'Volta Greens');
  assert.equal(saved.data.slug, 'volta-greens');
  assert.equal(saved.data.businessPhone, '024', 'a half-typed phone number may be saved');
  assert.equal(saved.data.city, '');
  assert.ok(new Date(saved.expiresAt).getTime() > Date.now() + 29 * 24 * 60 * 60 * 1000);
  const stored = await SellerApplicationDraft.findOne({ userId: applicantId }).lean();
  assert.equal(stored?.data?.businessName, 'Volta Greens');
  assert.equal(await SellerApplicationDraft.countDocuments(), 1);

  assert.equal((await other.get('/api/vendors/application/draft').expect(200)).body.draft, null);
  await other.delete('/api/vendors/application/draft').set(headers).expect(200);
  assert.equal(await SellerApplicationDraft.countDocuments({ userId: applicantId }), 1, "another account can't discard it");
});

test('the shop address check explains unusable and taken addresses', async () => {
  await visitor.get('/api/vendors/application/slug?slug=volta-greens').expect(401);
  await applicant.get('/api/vendors/application/slug').expect(400);
  assert.deepEqual((await applicant.get('/api/vendors/application/slug?slug=Volta-Greens').expect(200)).body, { slug: 'volta-greens', available: true });
  for (const slug of ['greenfarm', 'bad slug', '-edge', 'x'.repeat(61)]) {
    const { body } = await applicant.get(`/api/vendors/application/slug?slug=${encodeURIComponent(slug)}`).expect(200);
    assert.equal(body.available, false, slug);
    assert.ok(body.message);
  }
  await Vendor.create({ slug: 'taken-farm', name: 'Taken Farm', status: 'pending' });
  const taken = (await applicant.get('/api/vendors/application/slug?slug=taken-farm').expect(200)).body;
  assert.equal(taken.available, false);
  assert.match(taken.message, /taken/);
});

test('uploads check the file, and documents go to private storage without a link', async t => {
  await visitor.post('/api/vendors/application/documents?kind=ghana-card').set(headers).attach('document', pdf, 'card.pdf').expect(401);
  // Before Cloudinary is set up: a clear 503, nothing stored.
  await applicant.post('/api/vendors/application/logo').set(headers).attach('image', png, { filename: 'logo.png', contentType: 'image/png' }).expect(503);
  await applicant.post('/api/vendors/application/documents?kind=ghana-card').set(headers)
    .attach('document', pdf, { filename: 'card.pdf', contentType: 'application/pdf' }).expect(503);
  // File checks come first.
  await applicant.post('/api/vendors/application/documents?kind=passport').set(headers)
    .attach('document', pdf, { filename: 'card.pdf', contentType: 'application/pdf' }).expect(400);
  await applicant.post('/api/vendors/application/documents?kind=ghana-card').set(headers)
    .attach('document', Buffer.from('not a pdf at all'), { filename: 'card.pdf', contentType: 'application/pdf' }).expect(400);
  await applicant.post('/api/vendors/application/documents?kind=ghana-card').set(headers)
    .attach('document', pdf, { filename: 'card.txt', contentType: 'text/plain' }).expect(400);
  const large = await applicant.post('/api/vendors/application/documents?kind=ghana-card').set(headers)
    .attach('document', Buffer.alloc(4 * 1024 * 1024 + 1), { filename: 'card.pdf', contentType: 'application/pdf' }).expect(413);
  assert.match(large.body.message, /4 MB/);
  await applicant.post('/api/vendors/application/logo').set(headers)
    .attach('image', Buffer.from('not a picture'), { filename: 'logo.png', contentType: 'image/png' }).expect(400);

  const cloud = fakeCloudinary(t);
  const logo = (await applicant.post('/api/vendors/application/logo').set(headers)
    .attach('image', png, { filename: 'logo.png', contentType: 'image/png' }).expect(201)).body;
  assert.match(logo.url, /^https:\/\//);
  assert.equal(cloud.uploads[0]?.folder, `greenfarm/seller-applications/${applicantId}/logo`);

  const first = (await applicant.post('/api/vendors/application/documents?kind=ghana-card').set(headers)
    .attach('document', pdf, { filename: 'my card.pdf', contentType: 'application/pdf' }).expect(201)).body.document;
  assert.deepEqual(Object.keys(first).sort(), ['bytes', 'format', 'kind', 'name', 'uploadedAt']);
  assert.equal(first.name, 'my card.pdf');
  assert.equal(cloud.uploads[1]?.type, 'authenticated', 'documents are never publicly delivered');
  assert.equal(cloud.uploads[1]?.folder, `greenfarm/seller-applications/${applicantId}/documents`);
  const firstId = (await SellerApplicationDraft.findOne({ userId: applicantId }).lean())!.documents[0]!.publicId;

  // A second Ghana Card replaces the first, whose stored copy is deleted.
  await applicant.post('/api/vendors/application/documents?kind=ghana-card').set(headers)
    .attach('document', png, { filename: 'card.png', contentType: 'image/png' }).expect(201);
  assert.deepEqual(cloud.deleted, [firstId]);
  await applicant.post('/api/vendors/application/documents?kind=business-certificate').set(headers)
    .attach('document', pdf, { filename: 'certificate.pdf', contentType: 'application/pdf' }).expect(201);
  let draft = (await applicant.get('/api/vendors/application/draft').expect(200)).body.draft;
  assert.deepEqual(draft.documents.map((item: { kind: string }) => item.kind).sort(), ['business-certificate', 'ghana-card']);
  assert.ok(draft.documents.every((item: Record<string, unknown>) => !('publicId' in item)));
  assert.equal(draft.data.businessName, 'Volta Greens', 'uploading keeps what was typed');

  await applicant.delete('/api/vendors/application/documents/business-certificate').set(headers).expect(200);
  assert.equal(cloud.deleted.length, 2);
  draft = (await applicant.get('/api/vendors/application/draft').expect(200)).body.draft;
  assert.deepEqual(draft.documents.map((item: { kind: string }) => item.kind), ['ghana-card']);
  assert.equal(draft.documents[0].format, 'png');
});

test('submitting runs every check, records the terms and documents privately, and happens once', async t => {
  // Applying is limited to 8 attempts an hour per account, so the checks are shared between two accounts.
  const apply = (body: Record<string, unknown>, agent = applicant) => agent.post('/api/vendors/apply').set(headers).send(body);
  await apply({ ...application, acceptTerms: undefined }).expect(400);
  await apply({ ...application, acceptTerms: 'yes' }).expect(400);
  await apply({ ...application, region: 'Atlantis' }).expect(400);
  await apply({ ...application, description: 'Too short' }).expect(400);
  await apply({ ...application, digitalAddress: '12345' }, other).expect(400);
  await apply({ ...application, whatsapp: '12' }, other).expect(400);
  await apply({ ...application, logo: 'http://example.test/logo.png' }, other).expect(400);
  await apply({ ...application, city: undefined }, other).expect(400);
  await apply({ ...application, slug: 'taken-farm' }).expect(409);

  const created = (await apply({ ...application, logo: 'https://res.example.test/logo.png', status: 'approved', ownerId: new mongoose.Types.ObjectId() }).expect(201)).body.vendor;
  assert.deepEqual(created, { slug: 'volta-greens', name: 'Volta Greens', status: 'pending' });
  const vendor = await Vendor.findOne({ slug: 'volta-greens' }).select('+administration +ownerId').lean();
  assert.ok(vendor);
  assert.equal(String(vendor.ownerId), applicantId);
  assert.equal(vendor.location, 'Ho, Volta');
  assert.equal(vendor.description, application.description);
  assert.equal(vendor.logo, 'https://res.example.test/logo.png');
  assert.ok(vendor.profileCompletedAt);
  const admin = vendor.administration!;
  assert.equal(admin.region, 'Volta');
  assert.equal(admin.city, 'Ho');
  assert.equal(admin.address, 'Plot 4, Bankoe Road');
  assert.equal(admin.digitalAddress, 'VH-0123-4567');
  assert.equal(admin.whatsapp, '0241234567');
  assert.equal(admin.registrationNumber, 'BN123456789');
  assert.equal(admin.registrationCountry, 'GH');
  assert.equal(admin.termsVersion, SELLER_TERMS_VERSION);
  assert.ok(admin.termsAcceptedAt);
  assert.deepEqual(admin.documents?.map((item) => item.kind), ['ghana-card']);
  assert.equal(await SellerApplicationDraft.countDocuments({ userId: applicantId }), 0, 'the draft goes with the submission');
  assert.equal(await VendorMembership.countDocuments({ userId: applicantId, role: 'owner' }), 1);

  // The owner sees the application, not the private registry data.
  const mine = (await applicant.get('/api/vendors/mine').expect(200)).body.vendors[0];
  assert.equal(mine.status, 'pending');
  assert.equal(mine.administration, undefined);
  const after = (await applicant.get('/api/vendors/application/draft').expect(200)).body;
  assert.deepEqual(after, { draft: null, application: { slug: 'volta-greens', name: 'Volta Greens', status: 'pending', canResubmit: false } });

  // Once applied, nothing more can be saved or uploaded, and a second application is refused.
  fakeCloudinary(t);
  await applicant.put('/api/vendors/application/draft').set(headers).send({ businessName: 'Second' }).expect(409);
  await applicant.post('/api/vendors/application/documents?kind=business-certificate').set(headers)
    .attach('document', pdf, { filename: 'certificate.pdf', contentType: 'application/pdf' }).expect(409);
  await apply({ ...application, slug: 'volta-greens-two' }).expect(409);
  assert.equal(await SellerApplicationDraft.countDocuments({ userId: applicantId }), 0);

  // Another applicant's documents never come from the request body.
  const second = (await other.post('/api/vendors/apply').set(headers)
    .send({ ...application, slug: 'other-greens', documents: [{ kind: 'ghana-card', publicId: 'someone-else', format: 'pdf', uploadedAt: new Date() }] }).expect(201)).body.vendor;
  const otherVendor = await Vendor.findOne({ slug: second.slug }).select('+administration').lean();
  assert.equal(otherVendor?.administration?.documents, undefined);
});
