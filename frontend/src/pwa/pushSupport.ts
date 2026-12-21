/**
 * The parts of web push that need no browser: whether a device can receive push (pushSupport), the VAPID public key in
 * the form PushManager wants (keyBytes, keyText) and which key to use (chooseKey). Module: pwa; used by pwa/push.ts and
 * tested in tests/push.test.ts.
 */
import { manualInstallWay } from './install.ts';

export type PushSupport = 'supported' | 'unsupported' | 'ios-home-screen' | 'ios-update' | 'insecure' | 'not-live';
export interface PushEnvironment {
  userAgent: string; maxTouchPoints: number; installed: boolean; secure: boolean; production: boolean;
  serviceWorker: boolean; pushManager: boolean; notifications: boolean;
}

/**
 * What this device can do. iPhone and iPad receive web push only in the app added to the Home Screen, from iOS 16.4;
 * in Safari itself there is no PushManager, so the settings explain how instead of showing a button that can't work.
 */
export function pushSupport(env: PushEnvironment): PushSupport {
  if (manualInstallWay(env.userAgent, env.maxTouchPoints) === 'ios') {
    // iPadOS in desktop mode reports a Mac without the OS version: new enough, as desktop mode came later.
    const version = /OS (\d+)_(\d+)/.exec(env.userAgent);
    if (version && (Number(version[1]) < 16 || (Number(version[1]) === 16 && Number(version[2]) < 4))) return 'ios-update';
    if (!env.installed) return 'ios-home-screen';
  }
  if (!env.production) return 'not-live';
  if (!env.secure) return 'insecure';
  return env.serviceWorker && env.pushManager && env.notifications ? 'supported' : 'unsupported';
}

/** Why turning push on didn't work, for the settings to explain. */
export type PushProblem = 'denied' | 'dismissed' | 'key-mismatch' | 'unavailable' | 'not-ready';
export class PushError extends Error {
  readonly code: PushProblem;
  constructor(code: PushProblem) { super(code); this.code = code; }
}

/** The public key as PushManager wants it. */
export function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const base64 = key.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(key.length / 4) * 4, '=');
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
/** The key a subscription was made with, to compare with the current one. */
export function keyText(buffer: ArrayBuffer | null | undefined) {
  if (!buffer) return '';
  let binary = '';
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
/**
 * The key to subscribe with: the one built into the site (VITE_VAPID_PUBLIC_KEY), which must equal the server's, or
 * the server's when the build has none. Different keys mean the server's messages would be refused by every browser.
 */
export function chooseKey(built: string | undefined, server: string | null) {
  const own = built?.trim() ?? '';
  if (own && server && own !== server) throw new PushError('key-mismatch');
  const key = own || server;
  if (!key) throw new PushError('unavailable');
  return key;
}
