/**
 * Safety catches for the live site's database (security audit GF-03, config/liveDatabase.ts). Covers: only Vercel's
 * production deployment counts as the live site; marking changes nothing the second time; a local server refuses a
 * live database unless backend/.env says ALLOW_LIVE_DATABASE=yes, and then warns; helper scripts change a live database
 * only with --live-database, while dry runs still work; and which database rights count as too many.
 * The server and scripts run as a person would, but from an empty folder so no real .env file is read, against an
 * isolated in-memory MongoDB, never the real database.
 */
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { openDatabase } from '../config/database.js';
import { checkLocalDatabase, checkScriptDatabase, isLiveDatabase, isLiveDeployment, liveDatabaseAllowed, markLiveDatabase, rightsBeyond } from '../config/liveDatabase.js';

const backend = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const loader = `file:///${path.join(backend, 'node_modules/tsx/dist/loader.mjs').replaceAll('\\', '/')}`;
const NAME = 'live_database_test';
let db: MongoMemoryReplSet;
let folder: string;

before(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.16' } });
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'greenfarm-live-database-'));
  await openDatabase(db.getUri(NAME), undefined, { autoIndex: false });
});
beforeEach(async () => { await mongoose.connection.db!.collection('deployment').deleteMany({}); });
after(async () => { await mongoose.disconnect(); await db.stop(); fs.rmSync(folder, { recursive: true, force: true }); });

/** The settings a child process gets: this test's database, and nothing from a real .env. */
const settings = (extra: Record<string, string> = {}) => ({
  ...process.env, NODE_OPTIONS: '', NODE_ENV: 'development', ALLOW_LIVE_DATABASE: '', MONGODB_URI: db.getUri(NAME), MONGODB_DB_NAME: NAME, ...extra,
});

test('only the production deployment on Vercel is the live site', () => {
  assert.equal(isLiveDeployment({ VERCEL_ENV: 'production' }), true);
  assert.equal(isLiveDeployment({ VERCEL_ENV: 'preview' }), false);
  assert.equal(isLiveDeployment({}), false);
  assert.equal(liveDatabaseAllowed({ ALLOW_LIVE_DATABASE: ' Yes ' }), true);
  for (const value of ['', 'true', '1', 'no']) assert.equal(liveDatabaseAllowed({ ALLOW_LIVE_DATABASE: value }), false, value);
});

test('marking the live database writes one record once, and changes nothing after that', async () => {
  assert.equal(await isLiveDatabase(), false);
  await markLiveDatabase();
  const first = await mongoose.connection.db!.collection('deployment').findOne({ _id: 'database' as never });
  await markLiveDatabase();
  const records = await mongoose.connection.db!.collection('deployment').find().toArray();
  assert.equal(records.length, 1);
  assert.deepEqual(records[0], first, 'the second mark changes nothing');
  assert.equal(await isLiveDatabase(), true);
});

test('a local check refuses the live database without ALLOW_LIVE_DATABASE=yes, and lets other databases through', async () => {
  assert.equal(await checkLocalDatabase({}), false, 'an unmarked database is not the live one');
  await markLiveDatabase();
  await assert.rejects(checkLocalDatabase({}), /^Error: ALLOW_LIVE_DATABASE is not set/);
  await assert.rejects(checkLocalDatabase({ ALLOW_LIVE_DATABASE: 'true' }), /ALLOW_LIVE_DATABASE/);
  assert.equal(await checkLocalDatabase({ ALLOW_LIVE_DATABASE: 'yes' }), true);
});

test('scripts read a live database freely, and change it only with --live-database', async () => {
  assert.equal(await checkScriptDatabase([], true), false);
  await markLiveDatabase();
  assert.equal(await checkScriptDatabase([], false), true, 'a dry run is not stopped');
  await assert.rejects(checkScriptDatabase(['--apply'], true), /--live-database/);
  assert.equal(await checkScriptDatabase(['--apply', '--live-database'], true), true);
});

/** Starts server.ts as `npm start` would and waits for it to stop or to say it is ready (then stops it). */
function startServer(extra: Record<string, string>) {
  return new Promise<{ code: number | null; output: string }>((resolve) => {
    const child = spawn(process.execPath, ['--import', loader, path.join(backend, 'server.ts')], {
      cwd: folder, env: settings({ JWT_SECRET_KEY: randomBytes(32).toString('hex'), PORT: '0', ...extra }),
    });
    let output = '';
    const timer = setTimeout(() => child.kill(), 90_000);
    const read = (chunk: Buffer) => { output += chunk; if (output.includes('GreenFarm API ready')) child.kill(); };
    child.stdout.on('data', read); child.stderr.on('data', read);
    child.on('exit', (code) => { clearTimeout(timer); resolve({ code, output }); });
  });
}

test('the local server refuses to start on the live database unless it is allowed, and then warns', async () => {
  await markLiveDatabase();
  const refused = await startServer({});
  assert.equal(refused.code, 1);
  assert.match(refused.output, /Unable to start GreenFarm API: ALLOW_LIVE_DATABASE is not set/);
  assert.doesNotMatch(refused.output, /ready/);

  const allowed = await startServer({ ALLOW_LIVE_DATABASE: 'yes' });
  assert.match(allowed.output, /WARNING: this computer is using the live site's database/);
  assert.match(allowed.output, /GreenFarm API ready/);
});

test('the local server starts quietly on any other database', async () => {
  const started = await startServer({});
  assert.match(started.output, /GreenFarm API ready/);
  assert.doesNotMatch(started.output, /live site's database/);
});

/** Runs a helper script as a person would. */
const run = (script: string, ...args: string[]) => new Promise<{ code: number; output: string }>((resolve) => {
  execFile(process.execPath, ['--import', loader, path.join(backend, 'scripts', script), ...args], { cwd: folder, env: settings() },
    (error, stdout, stderr) => resolve({ code: error ? 1 : 0, output: stdout + stderr }));
});

test('helper scripts change the live database only when the command says --live-database', async () => {
  await markLiveDatabase();
  const backup = path.join(folder, 'categories.json');
  const dryRun = await run('adoptMainCategories.ts');
  assert.equal(dryRun.code, 0, dryRun.output);
  assert.match(dryRun.output, /is the live site's/);
  const refused = await run('adoptMainCategories.ts', '--apply', '--backup', backup);
  assert.equal(refused.code, 1);
  assert.match(refused.output, /Add --live-database/);
  assert.equal(fs.existsSync(backup), false, 'nothing was changed or recorded');
  for (const script of ['migrateSellingOptions.ts', 'moveImagesToCloudinary.ts']) {
    const other = await run(script, '--apply', '--backup', path.join(folder, `${script}.json`));
    assert.match(other.output, /Add --live-database/, script);
  }
  const applied = await run('adoptMainCategories.ts', '--apply', '--backup', backup, '--live-database');
  assert.equal(applied.code, 0, applied.output);
  assert.ok(fs.existsSync(backup), 'with the flag, the change is made and recorded');
});

test("rights beyond reading and writing the app's own database are reported by role name only", () => {
  assert.deepEqual(rightsBeyond([{ role: 'readWrite', db: 'greenfarm' }], 'greenfarm'), []);
  assert.deepEqual(rightsBeyond([{ role: 'readWrite', db: 'greenfarm' }, { role: 'atlasAdmin', db: 'admin' }], 'greenfarm'), ['atlasAdmin@admin']);
  assert.deepEqual(rightsBeyond([{ role: 'readWriteAnyDatabase', db: 'admin' }], 'greenfarm'), ['readWriteAnyDatabase@admin']);
  assert.deepEqual(rightsBeyond([{ role: 'readWrite', db: 'another' }], 'greenfarm'), ['readWrite@another']);
});

test('the live site marks its database after its first answer; a preview deployment does not', async () => {
  Object.assign(process.env, { MONGODB_URI: db.getUri(NAME), MONGODB_DB_NAME: '', JWT_SECRET_KEY: randomBytes(32).toString('hex'), VERCEL: '', VERCEL_ENV: 'preview' });
  const { default: request } = await import('supertest');
  const { default: server } = await import('../serverless.js');
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  try {
    await request(server).get('/api/health').expect(200);
    await wait(1500);
    assert.equal(await isLiveDatabase(), false, 'a preview leaves the database alone');
    process.env.VERCEL_ENV = 'production';
    await request(server).get('/api/health').expect(200);
    const started = Date.now();
    while (!(await isLiveDatabase()) && Date.now() - started < 30_000) await wait(100);
    assert.equal(await isLiveDatabase(), true);
  } finally { delete process.env.VERCEL_ENV; }
});
