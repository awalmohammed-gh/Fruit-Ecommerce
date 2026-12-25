/**
 * The second sign-in step for administrators: a 6-digit code from an app on their phone. Module: authentication.
 * Used by controllers/authController.ts (sign-in) and controllers/twoStepController.ts (turning it on and off).
 *
 * How it works: the phone and the server share a secret. Both turn it and the current half minute into the same 6 digits
 * (the TOTP standard, RFC 6238, which every authenticator app follows), so nothing is sent to the phone at sign-in.
 *
 * What is stored, in the administrator's AdminSettings record:
 * - the secret, encrypted with a key made from the server's own secret, so a copy of the database can't make codes;
 * - backup codes for a lost phone, as keyed hashes; each works once;
 * - the half minute of the last code used, so a code someone saw over a shoulder can't be used again;
 * - `boundTo`: a fingerprint of the server's secret and, for the super admin, of the sign-in details set on the server.
 *   When these change the step is off. So changing ADMIN_PSD is the super admin's way back in when the phone and the
 *   backup codes are both lost, and a new server secret, which can't open the stored one, locks nobody out.
 *   Other administrators ask the super admin, whose temporary password turns it off (platformAdministrators.ts).
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt } from 'node:crypto';
import AdminSettings from '../models/AdminSettings.js';
import { adminVersion, isAdminEmail } from '../middleware/auth.js';
import type { AppConfig } from '../types.js';

const STEP_MS = 30_000;
/** Codes from the half minute before and after are accepted too: phone clocks are rarely exact. */
const DRIFT = 1;
const BACKUP_CODES = 10, BACKUP_LENGTH = 10;
// No 0, 1, I or O: they are easily mistaken for each other on paper.
const BACKUP_LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const keyFor = (config: AppConfig, use: 'secret' | 'backup' | 'managed') => createHmac('sha256', config.jwtSecret).update(`greenfarm-two-step:${use}`).digest();
const boundTo = (config: AppConfig, email: string) => (isAdminEmail(config, email) ? adminVersion(config) : keyFor(config, 'managed').toString('hex'));

/** Encrypts the secret (AES-256-GCM: changed data is refused, not misread). */
function seal(config: AppConfig, secret: Buffer) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', keyFor(config, 'secret'), iv);
  const data = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url');
}
function unseal(config: AppConfig, sealed: string) {
  const all = Buffer.from(sealed, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', keyFor(config, 'secret'), all.subarray(0, 12)).setAuthTag(all.subarray(12, 28));
  return Buffer.concat([decipher.update(all.subarray(28)), decipher.final()]);
}

/** The letters a person types into the app when they can't open it from this screen. */
function base32(bytes: Buffer) {
  const bits = [...bytes].map((byte) => byte.toString(2).padStart(8, '0')).join('');
  return (bits.match(/.{1,5}/g) ?? []).map((five) => BASE32[parseInt(five.padEnd(5, '0'), 2)]).join('');
}

export const stepAt = (time = Date.now()) => Math.floor(time / STEP_MS);
/** The 6 digits for one half minute (RFC 4226). */
export function codeFor(secret: Buffer, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const from = digest[19]! & 15;
  return String((digest.readUInt32BE(from) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
/** The half minute this code belongs to, or null when it is wrong, too old or too new. */
function matchingStep(secret: Buffer, code: string) {
  const now = stepAt();
  for (let step = now - DRIFT; step <= now + DRIFT; step++) if (codeFor(secret, step) === code) return step;
  return null;
}

const hashBackup = (config: AppConfig, code: string) => createHmac('sha256', keyFor(config, 'backup')).update(code).digest('hex');
const newBackupCode = () => Array.from({ length: BACKUP_LENGTH }, () => BACKUP_LETTERS[randomInt(BACKUP_LETTERS.length)]).join('');

type SavedTwoStep = { boundTo: string; enabledAt?: Date | null } | null | undefined;
/** Whether this stored step is on and still belongs to the server's current settings. For records already loaded with +twoStep. */
export const twoStepOn = (config: AppConfig, email: string, twoStep: SavedTwoStep) => !!twoStep?.enabledAt && twoStep.boundTo === boundTo(config, email);

const saved = async (config: AppConfig, email: string) => {
  const twoStep = (await AdminSettings.findOne({ email }).select('+twoStep').lean())?.twoStep;
  return twoStep?.boundTo === boundTo(config, email) ? twoStep : null;
};

/** Whether this administrator needs a code to sign in, and how many backup codes are left. */
export async function twoStepStatus(config: AppConfig, email: string) {
  const twoStep = await saved(config, email);
  return { on: !!twoStep?.enabledAt, backupCodesLeft: twoStep?.enabledAt ? twoStep.backupCodes.length : 0 };
}

/** Makes a new secret, not in use until a first code proves the phone has it. Shown to the administrator once. */
export async function beginTwoStep(config: AppConfig, email: string) {
  const secret = randomBytes(20), key = base32(secret);
  await AdminSettings.updateOne({ email }, { $set: { twoStep: { secret: seal(config, secret), boundTo: boundTo(config, email), enabledAt: null, lastStep: 0, backupCodes: [] } } });
  return { key, link: `otpauth://totp/${encodeURIComponent(`GreenFarm:${email}`)}?secret=${key}&issuer=GreenFarm` };
}

/** Turns the step on when the code is right. Returns the backup codes, which can't be read again, or null. */
export async function enableTwoStep(config: AppConfig, email: string, code: string) {
  const twoStep = await saved(config, email);
  if (!twoStep || twoStep.enabledAt) return null;
  const step = matchingStep(unseal(config, twoStep.secret), code);
  if (step === null) return null;
  const codes = Array.from({ length: BACKUP_CODES }, newBackupCode);
  // Only if this is still the secret that was checked: another tab may have started again.
  const { modifiedCount } = await AdminSettings.updateOne({ email, 'twoStep.secret': twoStep.secret, 'twoStep.enabledAt': null },
    { $set: { 'twoStep.enabledAt': new Date(), 'twoStep.lastStep': step, 'twoStep.backupCodes': codes.map((backup) => hashBackup(config, backup)) } });
  return modifiedCount ? codes.map((backup) => `${backup.slice(0, 5)}-${backup.slice(5)}`) : null;
}

/**
 * Uses up a code from the app or a backup code, and says which it was; null when it is wrong or was used before.
 * One atomic update marks it used, so of two sign-ins with the same code at the same moment only one gets in.
 */
export async function useCode(config: AppConfig, email: string, typed: string): Promise<'app' | 'backup' | null> {
  const twoStep = await saved(config, email);
  if (!twoStep?.enabledAt) return null;
  const code = typed.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (/^\d{6}$/.test(code)) {
    const step = matchingStep(unseal(config, twoStep.secret), code);
    if (step === null) return null;
    return (await AdminSettings.updateOne({ email, 'twoStep.secret': twoStep.secret, 'twoStep.lastStep': { $lt: step } }, { $set: { 'twoStep.lastStep': step } })).modifiedCount ? 'app' : null;
  }
  if (code.length !== BACKUP_LENGTH) return null;
  const hash = hashBackup(config, code);
  return (await AdminSettings.updateOne({ email, 'twoStep.backupCodes': hash }, { $pull: { 'twoStep.backupCodes': hash } })).modifiedCount ? 'backup' : null;
}

/**
 * True once for a step that was on but doesn't match this server's settings (ADMIN_PSD, ADMIN_EMAIL or the server secret
 * changed: the super admin's way back in), so the caller tells the owner once, not at every sign-in. The step itself is
 * kept, not deleted: a server with the old settings may share this database (a development computer), and there it is
 * still on. `noticedFor` remembers the settings already told about.
 */
export async function staleTwoStepNoticed(config: AppConfig, email: string) {
  const current = boundTo(config, email);
  const { modifiedCount } = await AdminSettings.updateOne(
    { email, 'twoStep.enabledAt': { $ne: null }, 'twoStep.boundTo': { $ne: current }, 'twoStep.noticedFor': { $ne: current } },
    { $set: { 'twoStep.noticedFor': current } });
  return modifiedCount > 0;
}

export const disableTwoStep = (email: string) => AdminSettings.updateOne({ email }, { $unset: { twoStep: 1 } });
