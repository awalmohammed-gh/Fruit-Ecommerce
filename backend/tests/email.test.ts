import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { composeMessage, emailAddress, sendSmtp } from '../services/smtp.js';
import { emailFromEnv, outboxTransport } from '../services/email.js';
import { passwordResetEmail } from '../services/emailTemplates.js';

interface FakeOptions { auth?: string; user?: string; pass?: string; silent?: boolean }
/** A minimal SMTP server on 127.0.0.1 that records the conversation, for testing the client without a provider. */
async function fakeSmtp({ auth = 'PLAIN LOGIN', user = 'mailer', pass = 'S3cret-pass', silent = false }: FakeOptions = {}) {
  const commands: string[] = []; const messages: string[] = [];
  const server = net.createServer((socket) => {
    if (silent) return;
    let buffer = ''; let inData = false; let loginStep = 0; let loginUser = '';
    const say = (line: string) => socket.write(`${line}\r\n`);
    say('220 fake.greenfarm.test ESMTP');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      for (;;) {
        if (inData) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end < 0) return;
          messages.push(buffer.slice(0, end).replace(/^\.\./gm, '.'));
          buffer = buffer.slice(end + 5); inData = false; say('250 queued');
          continue;
        }
        const end = buffer.indexOf('\r\n');
        if (end < 0) return;
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        commands.push(line);
        if (loginStep === 1) { loginUser = Buffer.from(line, 'base64').toString(); loginStep = 2; say('334 UGFzc3dvcmQ6'); continue; }
        if (loginStep === 2) { loginStep = 0; say(loginUser === user && Buffer.from(line, 'base64').toString() === pass ? '235 ok' : '535 bad credentials'); continue; }
        const verb = line.split(' ')[0]!.toUpperCase();
        if (verb === 'EHLO') { say('250-fake.greenfarm.test'); if (auth) say(`250-AUTH ${auth}`); say('250 8BITMIME'); }
        else if (verb === 'AUTH' && line.startsWith('AUTH PLAIN ')) { const [, u, p] = Buffer.from(line.slice(11), 'base64').toString().split('\0'); say(u === user && p === pass ? '235 ok' : '535 bad credentials'); }
        else if (verb === 'AUTH' && line === 'AUTH LOGIN') { loginStep = 1; say('334 VXNlcm5hbWU6'); }
        else if (verb === 'MAIL' || verb === 'RCPT') say('250 ok');
        else if (verb === 'DATA') { inData = true; say('354 go ahead'); }
        else if (verb === 'QUIT') { say('221 bye'); socket.end(); }
        else say('502 not implemented');
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;
  return { port, commands, messages, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

const message = passwordResetEmail({ to: 'ama@example.com', account: 'customer', name: 'Ama', link: 'https://shop.greenfarm.test/reset-password#token=abc', minutes: 15 });
const outgoing = { ...message, from: 'GreenFarm <no-reply@greenfarm.test>' };
/** The decoded text of each MIME part of a raw message. */
const parts = (raw: string) => [...raw.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/g)].map((match) => Buffer.from(match[1]!.replace(/\r\n/g, ''), 'base64').toString('utf8'));

test('sends through an SMTP server with AUTH PLAIN: envelope, headers and both bodies arrive intact', async () => {
  const smtp = await fakeSmtp();
  try {
    await sendSmtp({ host: '127.0.0.1', port: smtp.port, secure: false, user: 'mailer', pass: 'S3cret-pass' }, outgoing);
    assert.deepEqual(smtp.commands.filter((line) => !line.startsWith('AUTH')), ['EHLO greenfarm.test', 'MAIL FROM:<no-reply@greenfarm.test>', 'RCPT TO:<ama@example.com>', 'DATA', 'QUIT']);
    assert.equal(smtp.messages.length, 1);
    const raw = smtp.messages[0]!;
    assert.match(raw, /^From: GreenFarm <no-reply@greenfarm\.test>\r\n/);
    assert.match(raw, /\r\nTo: ama@example\.com\r\n/);
    assert.match(raw, /\r\nSubject: Reset your GreenFarm password\r\n/);
    assert.match(raw, /\r\nMessage-ID: <[0-9a-f]{32}@greenfarm\.test>\r\n/);
    assert.doesNotMatch(raw, /[^\r]\n/, 'CRLF line endings only');
    const [text, html] = parts(raw);
    assert.equal(text, message.text);
    assert.equal(html, message.html);
  } finally { await smtp.close(); }
});

test('falls back to AUTH LOGIN, and wrong credentials fail without the password in the error', async () => {
  const smtp = await fakeSmtp({ auth: 'LOGIN' });
  try {
    await sendSmtp({ host: '127.0.0.1', port: smtp.port, secure: false, user: 'mailer', pass: 'S3cret-pass' }, outgoing);
    assert.ok(smtp.commands.includes('AUTH LOGIN'));
    const error = await sendSmtp({ host: '127.0.0.1', port: smtp.port, secure: false, user: 'mailer', pass: 'Wrong-pass' }, outgoing).then(() => null, (failure: Error) => failure);
    assert.ok(error);
    assert.match(error.message, /535/);
    assert.doesNotMatch(error.message, /Wrong-pass|V3Jvbmct/);
    assert.equal(smtp.messages.length, 1, 'nothing sent after the refused sign-in');
  } finally { await smtp.close(); }
});

test('refuses to sign in or send over an unencrypted connection unless the server is on this machine', async () => {
  const smtp = await fakeSmtp();
  try {
    // A server that doesn't offer STARTTLS, treated as remote: the client stops before AUTH and MAIL.
    await assert.rejects(sendSmtp({ host: '127.0.0.1', port: smtp.port, secure: false, user: 'mailer', pass: 'S3cret-pass', requireTls: true }, outgoing), /does not offer STARTTLS/);
    assert.equal(smtp.commands.some((line) => line.startsWith('AUTH') || line.startsWith('MAIL')), false);
    assert.equal(smtp.messages.length, 0);
  } finally { await smtp.close(); }
});

test('a server that never answers times out instead of hanging the request', async () => {
  const smtp = await fakeSmtp({ silent: true });
  try {
    const started = Date.now();
    await assert.rejects(sendSmtp({ host: '127.0.0.1', port: smtp.port, secure: false, timeoutMs: 300 }, outgoing), /did not respond in time|closed/);
    assert.ok(Date.now() - started < 3000);
  } finally { await smtp.close(); }
});

test('header injection is refused and addresses are validated', () => {
  assert.throws(() => composeMessage({ ...outgoing, subject: 'Hi\r\nBcc: victim@example.com' }), /single line/);
  assert.throws(() => composeMessage({ ...outgoing, to: 'a@b.co\nBcc: c@d.co' }), /single line/);
  assert.equal(emailAddress('GreenFarm <no-reply@greenfarm.com>'), 'no-reply@greenfarm.com');
  assert.equal(emailAddress('no-reply@greenfarm.com'), 'no-reply@greenfarm.com');
  assert.equal(emailAddress('not an address'), null);
  assert.match(composeMessage({ ...outgoing, subject: 'Réinitialiser' }), /Subject: =\?UTF-8\?B\?/);
});

test('email settings from the environment: off when unset, never a crash on bad values, outbox never in production', () => {
  const warnings: string[] = []; const original = console.warn;
  console.warn = (line: string) => { warnings.push(line); };
  try {
    assert.equal(emailFromEnv({}), null, 'nothing configured: email is off, quietly');
    assert.equal(warnings.length, 0);
    const smtp = emailFromEnv({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: '587', SMTP_USER: 'u', SMTP_PASS: 'top-secret', EMAIL_FROM: 'GreenFarm <no-reply@greenfarm.com>' });
    assert.equal(smtp?.transport.name, 'smtp');
    assert.equal(smtp?.from, 'GreenFarm <no-reply@greenfarm.com>');
    assert.equal(emailFromEnv({ SMTP_HOST: 'smtp.example.com', EMAIL_FROM: 'nope' }), null);
    assert.equal(emailFromEnv({ SMTP_HOST: 'smtp.example.com', EMAIL_FROM: 'a@b.co', SMTP_USER: 'only-user' }), null);
    assert.equal(emailFromEnv({ SMTP_HOST: 'smtp.example.com', EMAIL_FROM: 'a@b.co', SMTP_PORT: 'abc' }), null);
    assert.equal(emailFromEnv({ SMTP_HOST: 'smtp.example.com', EMAIL_FROM: 'a@b.co', SMTP_SECURE: 'yes' }), null);
    assert.equal(emailFromEnv({ EMAIL_TRANSPORT: 'outbox', NODE_ENV: 'production' }), null);
    assert.equal(emailFromEnv({ EMAIL_TRANSPORT: 'outbox', NODE_ENV: 'development' })?.transport.name, 'outbox');
    assert.equal(emailFromEnv({ EMAIL_TRANSPORT: 'carrier-pigeon' }), null);
    assert.ok(warnings.length >= 6);
    assert.ok(warnings.every((line) => !line.includes('top-secret')));
  } finally { console.warn = original; }
});

test('the development outbox writes a readable .eml file and nothing else', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'greenfarm-outbox-'));
  const logged: string[] = []; const original = console.log;
  console.log = (line: string) => { logged.push(line); };
  try {
    await outboxTransport(directory).send(outgoing);
    const [file] = await readdir(directory);
    assert.match(file!, /\.eml$/);
    const [text] = parts(await readFile(path.join(directory, file!), 'utf8'));
    assert.match(text!, /reset-password#token=abc/);
    assert.ok(logged.every((line) => !line.includes('token=')), 'the log names the file, not the link');
  } finally { console.log = original; await rm(directory, { recursive: true, force: true }); }
});
