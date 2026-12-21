/**
 * Web push settings (VAPID): read once from the environment, checked, and given to the web-push library once, when
 * the app is created (createApp). Module: push notifications, phase 2. Sending comes later (the delivery service).
 *
 * VAPID_PUBLIC_KEY   the public key (URL-safe Base64, 65 bytes). The browser needs the same value, as
 *                    VITE_VAPID_PUBLIC_KEY in the frontend's environment, to subscribe.
 * VAPID_PRIVATE_KEY  the private key (URL-safe Base64, 32 bytes). Server only: never VITE_-prefixed, never sent to a
 *                    browser, never written to a log or an error.
 * VAPID_SUBJECT      how a push service can reach GreenFarm: mailto:an-address-you-own, or an https: page.
 *
 * None of them set: push is simply off. Any of them wrong (one missing, a bad format, a public key that doesn't belong
 * to the private key): push is off and one warning names the setting, never its value, just as a bad Paystack key turns
 * mobile money off (services/paystack.ts). The rest of the site never depends on it, so it never stops the server.
 *
 * Keys are made once (npx web-push generate-vapid-keys) and kept: every browser's subscription is tied to the public
 * key, so a new pair means every device has to enable notifications again.
 */
import { createECDH } from 'node:crypto';
import { setVapidDetails } from 'web-push';

export interface PushSettings { publicKey: string; privateKey: string; subject: string }
type Env = Record<string, string | undefined>;

/** URL-safe Base64 without "=" padding, as the keys are generated; anything else is not a key. */
const decode = (value: string) => (/^[A-Za-z0-9_-]+$/.test(value) ? Buffer.from(value, 'base64url') : null);

/**
 * What is wrong with the settings, in words for the log (names only, never values); null when they can be used.
 * Checks more than web-push does: that the two keys are one pair. A mismatched pair passes web-push's own format
 * checks, and every push service then refuses every message.
 */
export function pushProblem({ publicKey, privateKey, subject }: PushSettings): string | null {
  const missing = [['VAPID_PUBLIC_KEY', publicKey], ['VAPID_PRIVATE_KEY', privateKey], ['VAPID_SUBJECT', subject]]
    .filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) return `${missing.join(' and ')} ${missing.length === 1 ? 'is' : 'are'} not set.`;
  const shownKey = decode(publicKey);
  // An uncompressed P-256 point: 65 bytes starting with 0x04.
  if (!shownKey || shownKey.length !== 65 || shownKey[0] !== 4) return 'VAPID_PUBLIC_KEY is not a VAPID public key (65 bytes in URL-safe Base64, no "=").';
  const secret = decode(privateKey);
  if (!secret || secret.length !== 32) return 'VAPID_PRIVATE_KEY is not a VAPID private key (32 bytes in URL-safe Base64, no "=").';
  try {
    const pair = createECDH('prime256v1');
    pair.setPrivateKey(secret);
    if (!pair.getPublicKey().equals(shownKey)) return 'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not one pair. Use the two keys that were generated together.';
  } catch {
    return 'VAPID_PRIVATE_KEY is not a valid P-256 private key.';
  }
  let url: URL | null = null;
  try { url = new URL(subject); } catch { /* reported below */ }
  const fine = url && ((url.protocol === 'mailto:' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(url.pathname))
    // Apple's push service refuses a localhost subject.
    || (url.protocol === 'https:' && url.hostname !== 'localhost'));
  return fine ? null : 'VAPID_SUBJECT must be mailto: followed by an address you own (mailto:info@example.com) or an https: page.';
}

/** The settings from the environment; null (push off) when none are set or something is wrong, with one warning. */
export function pushFromEnv(env: Env = process.env): PushSettings | null {
  const settings = { publicKey: env.VAPID_PUBLIC_KEY?.trim() ?? '', privateKey: env.VAPID_PRIVATE_KEY?.trim() ?? '', subject: env.VAPID_SUBJECT?.trim() ?? '' };
  if (!settings.publicKey && !settings.privateKey && !settings.subject) return null;
  const problem = pushProblem(settings);
  if (problem) {
    console.warn(`Push notifications are off: ${problem}`);
    return null;
  }
  return settings;
}

// Set once by createApp, like the other features used outside a request (services/paystack.ts).
let current: PushSettings | null = null;

/**
 * Gives the settings to web-push, once: every later send uses them, so nothing configures VAPID per message.
 * Null turns push off. web-push's own refusal is reported in fixed words, because its messages can quote values.
 */
export function usePush(settings: PushSettings | null) {
  current = null;
  if (!settings) return;
  try {
    setVapidDetails(settings.subject, settings.publicKey, settings.privateKey);
    current = settings;
  } catch {
    console.warn('Push notifications are off: the web-push library refused the VAPID settings.');
  }
}

/** Whether push notifications can be sent. */
export const pushOn = () => current !== null;
/** The public key browsers subscribe with (null when push is off). Public by design: safe to send to a browser. */
export const vapidPublicKey = () => current?.publicKey ?? null;
