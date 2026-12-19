/**
 * Upload security (services/uploadSecurity.ts, pdfInspection.ts, malwareScanner.ts, uploadedFiles.ts) against an
 * isolated in-memory MongoDB replica set (never the real database). Cloudinary is replaced by a stand-in that keeps
 * the bytes it receives; ClamAV by a small local TCP server speaking clamd's INSTREAM protocol. Every fixture is
 * harmless (tests/uploadFixtures.ts): the "program" is a few MZ bytes and the virus is the EICAR test file.
 *
 * Covers: valid JPEG, PNG and WebP (rebuilt, metadata gone, orientation applied, transparency kept, random names);
 * a program renamed .jpg or .pdf; a name, extension or declared type that doesn't match the content; corrupted,
 * oversized and pixel-bomb images; data hidden after an image; SVG and scripts; dangerous and direction-reversing
 * file names; valid, broken, encrypted, too-long PDFs and PDFs with attachments or JavaScript; malware found by the
 * scanner and the EICAR check; scanner failure (documents wait privately, images are refused); admins opening
 * unscanned documents; the background scan; one seller using another seller's file or uploading to another seller;
 * more than one file per request; the refused-upload limit; the policies endpoint and the security log.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import { Writable } from 'node:stream';
import { after, before, beforeEach, test, type TestContext } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import sharp from 'sharp';
import { createApp } from '../app.js';
import cloudinary from '../config/cloudinary.js';
import { openDatabase, prepareDatabase } from '../config/database.js';
import Category from '../models/Category.js';
import RateLimit from '../models/RateLimit.js';
import SellerApplication from '../models/SellerApplication.js';
import UploadedFile from '../models/UploadedFile.js';
import Vendor from '../models/Vendor.js';
import VendorActivity from '../models/VendorActivity.js';
import { scanPendingDocuments } from '../services/uploadedFiles.js';
import { UPLOAD_MESSAGES } from '../services/uploadSecurity.js';
import { browser } from './agent.js';
import * as fixture from './uploadFixtures.js';

const credentials = { email: 'uploads@example.test', password: 'Upload-admin-123' };
const app = createApp({ jwtSecret: randomBytes(48).toString('hex'), email: null, admin: credentials });
const header = { 'X-GreenFarm-Request': 'true' };
const admin = browser(app);
const seller = browser(app);
const rival = browser(app);
const applicant = browser(app);
let db: MongoMemoryReplSet | undefined;
let vendorId = '';
let rivalVendorId = '';
const workspace = '/api/vendors/ama-farm';
const CLOUD = 'greenfarm-test-cloud';

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  await openDatabase(db.getUri('greenfarm_upload_security_test'), undefined, { autoIndex: false });
  await prepareDatabase();
  await Category.create([{ name: 'Fruit', slug: 'fruit' }]);
  await admin.post('/api/auth/admin/login').set(header).send(credentials).expect(200);
  const join = async (agent: typeof seller, name: string, email: string, slug: string) => {
    const userId = (await agent.post('/api/auth/register').set(header).send({ fullName: name, email, password: 'Vendor-user-123' }).expect(201)).body.user._id as string;
    const vendor = (await admin.post('/api/admin/vendors').set(header).send({ name: `${name} Farm`, slug }).expect(201)).body.vendor as { _id: string };
    await admin.patch(`/api/admin/vendors/${vendor._id}/status`).set(header).send({ status: 'approved' }).expect(200);
    await admin.put(`/api/admin/vendors/${vendor._id}/members/${userId}`).set(header).send({ active: true }).expect(200);
    return vendor._id;
  };
  vendorId = await join(seller, 'Ama', 'ama@example.test', 'ama-farm');
  rivalVendorId = await join(rival, 'Kojo', 'kojo@example.test', 'kojo-farm');
  await applicant.post('/api/auth/register').set(header).send({ fullName: 'Esi Applicant', email: 'esi@example.test', password: 'Applicant-123' }).expect(201);
});
after(async () => { await mongoose.disconnect(); await db?.stop(); });
// Each test starts with fresh rate-limit counters and no scanner.
beforeEach(async () => {
  await RateLimit.deleteMany({});
  delete process.env.CLAMAV_HOST;
  delete process.env.CLAMAV_PORT;
});

interface Stored { options: Record<string, unknown>; bytes: Buffer }
/** Cloudinary stand-in: keeps every upload's options and bytes, and every deletion. */
function storage(context: TestContext) {
  const stored: Stored[] = [];
  const deleted: string[] = [];
  context.mock.method(cloudinary, 'config', () => ({ cloud_name: CLOUD }));
  context.mock.method(cloudinary.uploader, 'upload_stream', (...args: unknown[]) => {
    const options = args[0] as Record<string, unknown>;
    const done = args.at(-1) as (error: null, result: { public_id: string; secure_url: string }) => void;
    const chunks: Buffer[] = [];
    return new Writable({
      write(chunk: Buffer, _encoding, callback) { chunks.push(chunk); callback(); },
      final(callback) {
        stored.push({ options, bytes: Buffer.concat(chunks) });
        const publicId = `${String(options.folder)}/${String(options.public_id)}`;
        done(null, { public_id: publicId, secure_url: `https://res.cloudinary.com/${CLOUD}/image/upload/v1/${publicId}.${String(options.format ?? 'jpg')}` });
        callback();
      },
    });
  });
  context.mock.method(cloudinary.uploader, 'destroy', async (publicId: string) => { deleted.push(publicId); return { result: 'ok' }; });
  return { stored, deleted };
}

/** A local stand-in for clamd: answers INSTREAM with OK, or FOUND when the bytes include `infected`. */
async function clamd(context: TestContext, infected = 'MALWARE-MARKER') {
  const scanned: Buffer[] = [];
  const server = net.createServer((socket) => {
    let data = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      data = Buffer.concat([data, chunk]);
      if (!data.subarray(0, 10).equals(Buffer.from('zINSTREAM\0'))) return;
      // Read the length-prefixed chunks up to the zero-length end marker.
      const parts: Buffer[] = [];
      let offset = 10;
      while (offset + 4 <= data.length) {
        const size = data.readUInt32BE(offset);
        if (size === 0) {
          const file = Buffer.concat(parts);
          scanned.push(file);
          socket.end(file.includes(infected) ? 'stream: Test.Malware FOUND\0' : 'stream: OK\0');
          return;
        }
        if (offset + 4 + size > data.length) return;
        parts.push(data.subarray(offset + 4, offset + 4 + size));
        offset += 4 + size;
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  process.env.CLAMAV_HOST = '127.0.0.1';
  process.env.CLAMAV_PORT = String((server.address() as net.AddressInfo).port);
  return { scanned };
}

const productImage = (file: Buffer, filename: string, contentType: string, agent = seller, path = `${workspace}/uploads/product-image`) =>
  agent.post(path).set(header).attach('image', file, { filename, contentType });
const document = (file: Buffer, filename: string, contentType = 'application/pdf', kind = 'id-front') =>
  applicant.post(`/api/vendors/application/documents?kind=${kind}`).set(header).attach('document', file, { filename, contentType });

test('valid JPEG, PNG and WebP pictures are rebuilt without metadata and stored under random names', async (context) => {
  const { stored } = storage(context);
  const jpeg = await productImage(fixture.jpeg, 'photo.jpg', 'image/jpeg').expect(201);
  await productImage(fixture.png, 'leaf.png', 'image/png').expect(201);
  await productImage(fixture.webp, 'basket.webp', 'image/webp').expect(201);
  assert.equal(jpeg.body.status, 'approved');
  assert.equal(stored.length, 3);
  const [first, second, third] = stored as [Stored, Stored, Stored];

  // The JPEG: EXIF (camera, GPS) gone, the rotation applied to the pixels (64 × 48 turned upright is 48 × 64).
  assert.ok(fixture.jpeg.includes('TestPhone'));
  assert.ok(!first.bytes.includes('TestPhone'));
  const photo = await sharp(first.bytes).metadata();
  assert.equal(photo.format, 'jpeg');
  assert.equal(photo.exif, undefined);
  assert.deepEqual([photo.width, photo.height], [48, 64]);
  assert.notDeepEqual(first.bytes, fixture.jpeg);
  // The PNG keeps its transparency; the WebP stays a WebP.
  const leaf = await sharp(second.bytes).metadata();
  assert.equal(leaf.format, 'png');
  assert.equal(leaf.hasAlpha, true);
  assert.equal((await sharp(third.bytes).metadata()).format, 'webp');

  // Random names chosen by the server, in this business's folder, never overwriting another file.
  for (const { options } of stored) {
    assert.match(String(options.public_id), /^[0-9a-f-]{36}$/);
    assert.equal(options.folder, `greenfarm/vendors/${vendorId}/products`);
    assert.equal(options.overwrite, false);
  }
  const record = await UploadedFile.findOne({ publicId: `greenfarm/vendors/${vendorId}/products/${String(first.options.public_id)}` }).lean();
  assert.equal(record?.status, 'approved');
  assert.deepEqual(record?.owner, { kind: 'vendor', id: vendorId });
  assert.equal(record?.category, 'product-image');
  assert.equal(record?.scan?.result, 'unscanned');
});

test('programs and scripts are refused whatever they are called', async (context) => {
  const { stored } = storage(context);
  const exe = await productImage(fixture.exe, 'photo.jpg', 'image/jpeg').expect(400);
  assert.equal(exe.body.message, UPLOAD_MESSAGES.failedChecks);
  assert.equal(exe.body.reason, 'executable');
  assert.equal((await document(fixture.exe, 'id.pdf')).status, 400);
  assert.equal((await productImage(fixture.script, 'photo.png', 'image/png').expect(400)).body.reason, 'script');
  assert.equal((await productImage(Buffer.from('<html><script>alert(1)</script></html>'), 'photo.png', 'image/png').expect(400)).body.reason, 'script');
  // SVG can carry scripts and is never accepted.
  const svg = await productImage(fixture.svg, 'logo.svg', 'image/svg+xml').expect(400);
  assert.equal(svg.body.message, UPLOAD_MESSAGES.unsupportedImage);
  assert.equal(stored.length, 0);
});

test('the extension and declared type must match what the file really is', async (context) => {
  const { stored } = storage(context);
  // A real PNG named .jpg, or declared as a JPEG.
  assert.equal((await productImage(fixture.png, 'leaf.jpg', 'image/jpeg').expect(400)).body.message, UPLOAD_MESSAGES.unverified);
  assert.equal((await productImage(fixture.png, 'leaf.png', 'image/jpeg').expect(400)).body.reason, 'type-mismatch');
  // No extension, or an unknown format.
  assert.equal((await productImage(fixture.png, 'leaf', 'image/png').expect(400)).body.reason, 'extension-mismatch');
  assert.equal((await productImage(Buffer.alloc(512, 0x11), 'noise.png', 'image/png').expect(400)).body.reason, 'unknown-format');
  // A PDF is not a product photo; a WebP is not a verification document.
  assert.equal((await productImage(fixture.pdf, 'photo.pdf', 'application/pdf').expect(400)).body.message, UPLOAD_MESSAGES.unsupportedImage);
  assert.equal((await document(fixture.webp, 'id.webp', 'image/webp').expect(400)).body.message, UPLOAD_MESSAGES.unsupportedDocument);
  assert.equal(stored.length, 0);
});

test('dangerous, double and direction-reversing file names are refused', async (context) => {
  storage(context);
  for (const name of ['photo.php.jpg', 'photo.exe.jpg', 'photo.jpg.exe', 'photo.html.png']) {
    assert.equal((await productImage(fixture.jpeg, name, 'image/jpeg').expect(400)).body.message, UPLOAD_MESSAGES.failedChecks, name);
  }
  // U+202E makes "photo\u202Egpj.exe" display as "photoexe.jpg".
  assert.equal((await productImage(fixture.jpeg, 'photo\u202Egpj.exe', 'image/jpeg').expect(400)).body.reason, 'unsafe-name');
  // A control character: refused by the name check, or before it when the form itself can't be read.
  await productImage(fixture.jpeg, 'photo\u0007.jpg', 'image/jpeg').expect(400);
  // A full-width full stop is read as a real one.
  assert.equal((await productImage(fixture.jpeg, 'photo\uFF0Eexe\uFF0Ejpg', 'image/jpeg').expect(400)).body.reason, 'dangerous-extension');
  // Ordinary names with dots and accents are fine.
  await productImage(fixture.jpeg, 'tomatoes.harvest.2026 – café.JPG', 'image/jpeg').expect(201);
});

test('corrupted, oversized and pixel-bomb images are refused; data after the picture is dropped', async (context) => {
  const { stored } = storage(context);
  assert.equal((await productImage(fixture.truncatedJpeg, 'cut.jpg', 'image/jpeg').expect(400)).body.message, UPLOAD_MESSAGES.processing);
  // Over the product photo limit (5 MB by default).
  const big = Buffer.concat([fixture.jpeg, Buffer.alloc(5 * 1024 * 1024)]);
  assert.equal((await productImage(big, 'big.jpg', 'image/jpeg').expect(413)).body.message, UPLOAD_MESSAGES.tooLarge);
  // 144 million pixels in under half a megabyte.
  const bomb = await productImage(fixture.hugePng, 'bomb.png', 'image/png').expect(400);
  assert.equal(bomb.body.reason, 'image-too-many-pixels');
  assert.equal(stored.length, 0);
  // A PHP script hidden after a real PNG: the picture is accepted, the script is not stored.
  await productImage(fixture.pngWithTrailer, 'polyglot.png', 'image/png').expect(201);
  assert.equal(stored.length, 1);
  assert.ok(!stored[0]!.bytes.includes('<?php'));
});

test('PDF documents: valid ones are stored privately; broken, encrypted, long, scripted or carrying files are refused', async (context) => {
  const { stored } = storage(context);
  const accepted = await document(fixture.pdf, 'certificate.pdf').expect(201);
  // No scanner configured: kept privately, waiting for a scan, and the applicant is told.
  assert.equal(accepted.body.document.check, 'pending');
  assert.match(accepted.body.message, /checked for malware/);
  assert.equal(stored.length, 1);
  assert.equal(stored[0]!.options.type, 'authenticated');
  assert.equal(stored[0]!.bytes.subarray(0, 5).toString(), '%PDF-');
  const record = await UploadedFile.findOne({ category: 'verification-document' }).lean();
  assert.equal(record?.status, 'pending');
  assert.equal(record?.delivery, 'private');
  assert.equal(record?.url, undefined);

  const refused = async (file: Buffer, reason: string) => {
    const response = await document(file, 'document.pdf').expect(400);
    assert.equal(response.body.reason, reason);
    return response;
  };
  await refused(fixture.brokenPdf, 'pdf-damaged');
  await refused(fixture.pdfWithAttachment, 'pdf-attachment');
  await refused(fixture.pdfWithJavaScript, 'pdf-javascript');
  await refused(fixture.pdfWithEscapedAction, 'pdf-javascript');
  assert.match((await refused(fixture.encryptedPdf, 'pdf-encrypted')).body.message, /Password-protected/);
  assert.match((await refused(fixture.longPdf, 'pdf-too-many-pages')).body.message, /at most 20 pages/);
  assert.equal(stored.length, 1);
});

test('the EICAR test file is refused before storage, even without a scanner', async (context) => {
  const { stored } = storage(context);
  const pdfWithEicar = Buffer.from(fixture.pdf.toString('latin1').replace('%%EOF', `%${fixture.eicar.toString('latin1')}\n%%EOF`), 'latin1');
  assert.equal((await document(pdfWithEicar, 'id.pdf').expect(400)).body.reason, 'malware-detected');
  const pngWithEicar = Buffer.concat([fixture.png, fixture.eicar]);
  const image = await productImage(pngWithEicar, 'leaf.png', 'image/png').expect(400);
  assert.equal(image.body.message, UPLOAD_MESSAGES.failedChecks);
  assert.equal(stored.length, 0);
});

test('with a scanner: clean files are approved, infected ones refused, and a failing scanner never counts as clean', async (context) => {
  const { stored } = storage(context);
  const { scanned } = await clamd(context);
  const clean = await document(fixture.pdf, 'id.pdf').expect(201);
  assert.equal(clean.body.document.check, 'approved');
  await productImage(fixture.jpeg, 'photo.jpg', 'image/jpeg').expect(201);
  assert.equal(scanned.length, 2);
  // The scanner sees the file as uploaded.
  assert.ok(scanned[1]!.equals(fixture.jpeg));

  const marked = Buffer.concat([fixture.png, Buffer.from('MALWARE-MARKER')]);
  assert.equal((await productImage(marked, 'leaf.png', 'image/png').expect(400)).body.reason, 'malware-detected');
  assert.equal(stored.length, 2);

  // The scanner stops answering: images are refused (503), documents wait privately for a later scan.
  process.env.CLAMAV_PORT = '1';
  const failed = await productImage(fixture.jpeg, 'photo.jpg', 'image/jpeg').expect(503);
  assert.equal(failed.body.message, UPLOAD_MESSAGES.processing);
  const waiting = await document(fixture.pdf, 'id-back.pdf', 'application/pdf', 'id-back').expect(201);
  assert.equal(waiting.body.document.check, 'pending');
});

test('admins open unscanned documents only after confirming, and the opening is recorded', async (context) => {
  storage(context);
  await document(fixture.pdf, 'certificate.pdf', 'application/pdf', 'business-certificate').expect(201);
  const application = (await SellerApplication.findOne({ 'verification.documents.kind': 'business-certificate' }).lean())!;
  const stored = application.verification!.documents!.find((item) => item.kind === 'business-certificate')!;
  // As approval does: the business record lists the same stored document.
  await Vendor.updateOne({ _id: vendorId }, { $set: { 'administration.documents': [stored] } });
  const inspected = await admin.get(`/api/admin/vendors/${vendorId}`).expect(200);
  assert.equal(inspected.body.administration.documents[0].check, 'pending');
  const path = `/api/admin/vendors/${vendorId}/documents/business-certificate`;
  const refused = await admin.get(path).expect(409);
  assert.equal(refused.body.scan, 'pending');
  context.mock.method(cloudinary.utils, 'private_download_url', () => 'https://api.cloudinary.com/signed-link');
  const opened = await admin.get(`${path}?unscanned=accept`).expect(200);
  assert.equal(opened.body.scan, 'pending');
  const viewed = await VendorActivity.findOne({ vendorId, action: 'platform-document-viewed' }).sort({ createdAt: -1 }).lean();
  assert.match(String(viewed?.reason), /malware scan/);
  // Once a scan has passed it, it opens directly; a document the scan rejected never opens.
  await UploadedFile.updateOne({ publicId: stored.publicId }, { $set: { status: 'approved' } });
  assert.equal((await admin.get(path).expect(200)).body.scan, 'approved');
  await UploadedFile.updateOne({ publicId: stored.publicId }, { $set: { status: 'rejected' } });
  await admin.get(`${path}?unscanned=accept`).expect(410);
});

test('the background scan approves clean waiting documents and removes infected ones', async (context) => {
  const { deleted } = storage(context);
  await UploadedFile.deleteMany({});
  await document(fixture.pdf, 'id.pdf').expect(201);
  await document(fixture.pdf, 'back.pdf', 'application/pdf', 'id-back').expect(201);
  const [cleanRecord, infectedRecord] = await UploadedFile.find({ status: 'pending' }).sort({ createdAt: 1 }).lean();
  // Nothing happens until a scanner is configured.
  assert.equal(await scanPendingDocuments(), 0);
  await clamd(context);
  context.mock.method(cloudinary.utils, 'private_download_url', (publicId: string) => `https://files.test/${publicId}`);
  context.mock.method(globalThis, 'fetch', async (link: string) =>
    new Response(link.includes(infectedRecord!.publicId) ? Buffer.concat([fixture.pdf, Buffer.from('MALWARE-MARKER')]) : fixture.pdf));
  assert.equal(await scanPendingDocuments(), 2);
  assert.equal((await UploadedFile.findById(cleanRecord!._id).lean())?.status, 'approved');
  const infected = await UploadedFile.findById(infectedRecord!._id).lean();
  assert.equal(infected?.status, 'rejected');
  assert.equal(infected?.scan?.signature, 'Test.Malware');
  assert.ok(deleted.includes(infectedRecord!.publicId));
  // The infected document is gone from the application, so it must be sent again.
  const application = (await SellerApplication.findOne({ 'verification.documents.publicId': cleanRecord!.publicId }).lean())!;
  assert.ok(!application.verification?.documents?.some((item) => item.publicId === infectedRecord!.publicId));
});

test("a seller can't upload to another business or use another business's pictures", async (context) => {
  storage(context);
  // Kojo is not a member of Ama Farm.
  await productImage(fixture.jpeg, 'photo.jpg', 'image/jpeg', rival).expect(404);
  const theirs = (await productImage(fixture.jpeg, 'photo.jpg', 'image/jpeg', rival, '/api/vendors/kojo-farm/uploads/product-image').expect(201)).body.url as string;
  assert.ok(theirs.includes(`/greenfarm/vendors/${rivalVendorId}/`));
  const ours = (await productImage(fixture.jpeg, 'photo.jpg', 'image/jpeg').expect(201)).body.url as string;
  const fields = { description: 'Fresh produce', price: 20, category: 'fruit', unit: 'kg', stock: 9 };
  const copied = await seller.post(`${workspace}/products`).set(header).send({ ...fields, name: 'Borrowed photo', image: theirs }).expect(400);
  assert.match(copied.body.message, /uploaded for this business/);
  await seller.post(`${workspace}/products`).set(header).send({ ...fields, name: 'Own photo', image: ours, gallery: [theirs] }).expect(400);
  // A transformation that could pull in another file is not a plain upload either.
  const layered = ours.replace('/image/upload/', `/image/upload/l_greenfarm:vendors:${rivalVendorId}:products/`);
  await seller.post(`${workspace}/products`).set(header).send({ ...fields, name: 'Layered', image: layered }).expect(400);
  await seller.post(`${workspace}/products`).set(header).send({ ...fields, name: 'Own photo', image: ours }).expect(201);
  // The logo and cover follow the same rule.
  const profile = { businessName: 'Ama Farm', description: 'Fresh fruit from Ama.', location: 'Kumasi', businessCategory: 'Fruit' };
  await seller.patch(`${workspace}/profile`).set(header).send({ ...profile, logo: theirs }).expect(400);
});

test('one file per request; repeated refused files pause uploads for the account', async (context) => {
  const { stored } = storage(context);
  const two = await seller.post(`${workspace}/uploads/product-image`).set(header)
    .attach('image', fixture.jpeg, { filename: 'a.jpg', contentType: 'image/jpeg' })
    .attach('image', fixture.jpeg, { filename: 'b.jpg', contentType: 'image/jpeg' }).expect(400);
  assert.equal(two.body.message, 'Upload one file at a time.');
  await RateLimit.deleteMany({});
  for (let attempt = 0; attempt < 10; attempt += 1) await productImage(fixture.exe, 'photo.jpg', 'image/jpeg').expect(400);
  const paused = await productImage(fixture.jpeg, 'photo.jpg', 'image/jpeg').expect(429);
  assert.match(paused.body.message, /Too many files were refused/);
  // Only that account: another seller can still upload.
  await productImage(fixture.jpeg, 'photo.jpg', 'image/jpeg', rival, '/api/vendors/kojo-farm/uploads/product-image').expect(201);
  assert.equal(stored.length, 1);
});

test('refusals are logged with the account, category, reason and request ID, never the file name', async (context) => {
  storage(context);
  const lines: string[] = [];
  context.mock.method(console, 'warn', (line: string) => { lines.push(line); });
  const response = await productImage(fixture.exe, 'secret-plan.jpg', 'image/jpeg').expect(400);
  const event = lines.map((line) => JSON.parse(line) as Record<string, unknown>).find((entry) => entry.event === 'upload-rejected');
  assert.ok(event);
  assert.equal(event.reason, 'product-image:executable');
  assert.equal(event.account, 'customer');
  assert.equal(event.vendorId, vendorId);
  assert.equal(event.requestId, response.headers['x-request-id']);
  assert.ok(!lines.join('\n').includes('secret-plan'));
});

test('the policies endpoint tells forms what each upload accepts', async () => {
  const { body } = await admin.get('/api/uploads/policies').expect(200);
  assert.deepEqual(body.categories['product-image'].kinds, ['jpeg', 'png', 'webp']);
  assert.equal(body.categories['product-image'].maxBytes, 5 * 1024 * 1024);
  assert.equal(body.categories['vendor-cover'].maxBytes, 8 * 1024 * 1024);
  assert.equal(body.categories['verification-document'].maxBytes, 10 * 1024 * 1024);
  assert.deepEqual(body.categories['verification-document'].kinds, ['pdf', 'jpeg', 'png']);
  assert.ok(!body.categories.favicon.extensions.includes('ico'));
  assert.equal(body.maxPdfPages, 20);
});
