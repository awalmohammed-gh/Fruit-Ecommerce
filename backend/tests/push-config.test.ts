/**
 * Web push settings (services/pushConfig.ts): what turns push on, what keeps it off, and that keys never reach a log.
 * Keys are generated fresh by web-push for each run; none are real.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { generateVAPIDKeys } from 'web-push';
import { createApp } from '../app.js';
import { pushFromEnv, pushOn, pushProblem, usePush, vapidPublicKey } from '../services/pushConfig.js';

const pair = generateVAPIDKeys(), other = generateVAPIDKeys();
const subject = 'mailto:info@greenfarm.test';
const env = (values: Record<string, string>) => ({ VAPID_PUBLIC_KEY: pair.publicKey, VAPID_PRIVATE_KEY: pair.privateKey, VAPID_SUBJECT: subject, ...values });

/** Runs `work` and returns what it warned, so each test can check the words and that no key is among them. */
function warnings(work: () => void) {
  const said: string[] = [], warn = console.warn;
  console.warn = (...parts: unknown[]) => { said.push(parts.join(' ')); };
  try { work(); } finally { console.warn = warn; }
  for (const line of said) for (const key of [pair.publicKey, pair.privateKey, other.publicKey, other.privateKey])
    assert.ok(!line.includes(key), 'a warning never contains a key');
  return said;
}

test('a generated pair with a mailto: or https: subject is accepted, and set up once', () => {
  let settings = null;
  assert.deepEqual(warnings(() => { settings = pushFromEnv(env({})); }), []);
  assert.deepEqual(settings, { publicKey: pair.publicKey, privateKey: pair.privateKey, subject });
  assert.deepEqual(pushFromEnv(env({ VAPID_SUBJECT: ' https://greenfarm-lovat.vercel.app ', VAPID_PUBLIC_KEY: ` ${pair.publicKey}\n` }))?.subject, 'https://greenfarm-lovat.vercel.app', 'spaces around values are ignored');
  usePush(settings);
  assert.equal(pushOn(), true);
  assert.equal(vapidPublicKey(), pair.publicKey, 'browsers get the public key');
  usePush(null);
  assert.equal(pushOn(), false);
  assert.equal(vapidPublicKey(), null);
});

test('nothing set: push is off without a warning', () => {
  assert.deepEqual(warnings(() => assert.equal(pushFromEnv({}), null)), []);
  assert.deepEqual(warnings(() => assert.equal(pushFromEnv({ VAPID_PUBLIC_KEY: ' ', VAPID_PRIVATE_KEY: '', VAPID_SUBJECT: '' }), null)), []);
});

test('one setting missing: push is off and the warning names it', () => {
  for (const [name, words] of [['VAPID_PUBLIC_KEY', 'VAPID_PUBLIC_KEY is not set'], ['VAPID_PRIVATE_KEY', 'VAPID_PRIVATE_KEY is not set'], ['VAPID_SUBJECT', 'VAPID_SUBJECT is not set']] as const) {
    let settings: unknown = 'unset';
    const said = warnings(() => { settings = pushFromEnv(env({ [name]: '' })); });
    assert.equal(settings, null, name);
    assert.equal(said.length, 1);
    assert.match(said[0]!, new RegExp(`^Push notifications are off: ${words}`));
  }
  assert.equal(pushProblem({ publicKey: '', privateKey: '', subject }), 'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not set.');
});

test('keys in the wrong format, or from two different pairs, are refused', () => {
  const problem = (values: Record<string, string>) => { let found: string | null = null; warnings(() => { found = pushProblem({ publicKey: pair.publicKey, privateKey: pair.privateKey, subject, ...values }); }); return found; };
  assert.match(problem({ publicKey: 'not-a-key' })!, /VAPID_PUBLIC_KEY is not a VAPID public key/);
  assert.match(problem({ publicKey: `${pair.publicKey}=` })!, /VAPID_PUBLIC_KEY is not/, 'padded Base64 is refused, as web-push refuses it');
  assert.match(problem({ publicKey: Buffer.from(pair.publicKey, 'base64url').toString('base64') })!, /VAPID_PUBLIC_KEY is not|not one pair/, 'standard Base64 is not URL-safe');
  assert.match(problem({ publicKey: pair.privateKey })!, /VAPID_PUBLIC_KEY is not a VAPID public key/, 'the private key in the public place');
  assert.match(problem({ privateKey: pair.publicKey })!, /VAPID_PRIVATE_KEY is not a VAPID private key/, 'the public key in the private place');
  assert.match(problem({ privateKey: randomBytes(16).toString('base64url') })!, /VAPID_PRIVATE_KEY is not a VAPID private key/);
  assert.match(problem({ privateKey: other.privateKey })!, /not one pair/, 'two keys that were not generated together');
  assert.match(problem({ publicKey: other.publicKey })!, /not one pair/);
  assert.equal(problem({}), null);
});

test('the subject must be a mailto: address or an https: page that a push service can use', () => {
  const problem = (value: string) => pushProblem({ ...pair, subject: value });
  for (const fine of ['mailto:info@greenfarm.com', 'https://greenfarm-lovat.vercel.app', 'https://greenfarm.com/contact'])
    assert.equal(problem(fine), null, fine);
  for (const wrong of ['info@greenfarm.com', 'mailto:', 'mailto:info', 'http://greenfarm.com', 'https://localhost', 'ftp://greenfarm.com', 'greenfarm'])
    assert.match(problem(wrong)!, /^VAPID_SUBJECT must be/, wrong);
});

test('createApp sets push up from the environment, and a site without keys starts as before', () => {
  const app = { jwtSecret: randomBytes(48).toString('hex'), secureCookies: false, sameSite: 'lax' as const, admin: null };
  const saved = { ...process.env };
  try {
    Object.assign(process.env, env({}));
    warnings(() => createApp(app));
    assert.equal(pushOn(), true, 'keys in the environment turn it on');
    assert.equal(vapidPublicKey(), pair.publicKey);
    process.env.VAPID_PRIVATE_KEY = other.privateKey;
    const said = warnings(() => createApp(app));
    assert.equal(pushOn(), false, 'a mismatched pair turns it off');
    assert.ok(said.some((line) => line.includes('not one pair')));
    delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY; delete process.env.VAPID_SUBJECT;
    warnings(() => createApp(app));
    assert.equal(pushOn(), false, 'no keys: the site starts, push is off');
    Object.assign(process.env, env({}));
    warnings(() => createApp({ ...app, push: null }));
    assert.equal(pushOn(), false, 'a caller that supplies push: null is never read from the environment');
  } finally {
    for (const name of ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']) if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name];
    usePush(null);
  }
});
