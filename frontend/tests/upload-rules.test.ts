import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_UPLOAD_RULES, UPLOAD_MESSAGES, acceptOf, formatBytes, limitLabel, mergeUploadRules, uploadProblem, uploadStage,
} from '../src/utils/uploadRules.ts';

const MB = 1024 * 1024;
const photo = DEFAULT_UPLOAD_RULES['product-image'];
const documents = DEFAULT_UPLOAD_RULES['verification-document'];

test('upload rules describe formats and limits the way forms show them', () => {
  assert.equal(limitLabel(photo), 'JPG, PNG or WebP, up to 5 MB');
  assert.equal(limitLabel(documents), 'PDF, JPG or PNG, up to 10 MB');
  assert.equal(formatBytes(820 * 1024), '820 KB');
  assert.equal(formatBytes(1.45 * MB), '1.5 MB');
  assert.match(acceptOf(photo), /image\/jpeg/);
  assert.match(acceptOf(photo), /\.webp/);
  assert.doesNotMatch(acceptOf(DEFAULT_UPLOAD_RULES.favicon), /ico|svg/);
  assert.equal(uploadStage(40), 'Uploading… 40%');
  assert.equal(uploadStage(100), 'Checking file…');
});

test('files are checked before sending, with the same messages as the server', () => {
  assert.equal(uploadProblem({ name: 'photo.jpg', type: 'image/jpeg', size: 1000 }, photo), '');
  assert.equal(uploadProblem({ name: 'Photo.JPEG', type: '', size: 1000 }, photo), '');
  assert.equal(uploadProblem({ name: 'logo.svg', type: 'image/svg+xml', size: 1000 }, photo), UPLOAD_MESSAGES.unsupportedImage);
  assert.equal(uploadProblem({ name: 'setup.exe', type: 'application/x-msdownload', size: 1000 }, photo), UPLOAD_MESSAGES.unsupportedImage);
  assert.equal(uploadProblem({ name: 'id.webp', type: 'image/webp', size: 1000 }, documents), UPLOAD_MESSAGES.unsupportedDocument);
  // A name that says JPG with a type that says something else.
  assert.equal(uploadProblem({ name: 'photo.jpg', type: 'application/pdf', size: 1000 }, photo), UPLOAD_MESSAGES.unverified);
  assert.equal(uploadProblem({ name: 'photo.jpg', type: 'image/jpeg', size: 0 }, photo), UPLOAD_MESSAGES.unverified);
  assert.match(uploadProblem({ name: 'photo.jpg', type: 'image/jpeg', size: 5 * MB + 1 }, photo), /maximum allowed upload size\. The limit is 5 MB/);
  assert.equal(uploadProblem({ name: 'certificate.pdf', type: 'application/pdf', size: 9 * MB }, documents), '');
});

test("the server's live limits replace the defaults; anything odd keeps the default", () => {
  const rules = mergeUploadRules({ categories: {
    'product-image': { kinds: ['jpeg', 'png', 'webp'], maxBytes: 4 * MB },
    favicon: { kinds: ['ico'], maxBytes: -1 },
  } });
  assert.equal(rules['product-image'].maxBytes, 4 * MB);
  assert.deepEqual(rules.favicon, DEFAULT_UPLOAD_RULES.favicon);
  assert.deepEqual(rules['vendor-cover'], DEFAULT_UPLOAD_RULES['vendor-cover']);
  assert.deepEqual(mergeUploadRules(null), DEFAULT_UPLOAD_RULES);
});
