/**
 * Emails to brands about their adverts, and the private link each advert is paid with (2026-12-22).
 * Module: brand advertising (BRAND_ADVERTISING.md). Used by services/brandAdverts.ts and brandPay.ts, after their
 * changes are saved (services/afterCommit.ts), so a mail problem never undoes anything.
 *
 * The link is /promote-your-brand/pay#<advert id>.<key>. The key is worked out from the server's secret and the id, so
 * nothing about it is stored, staff can send the same link again, and nobody can guess another advert's. It sits after
 * the #, which browsers never send to a server, so it isn't in any log. It opens only that advert's payment page: what
 * it is, its price and its days, never contact details. A new server secret makes old links stop working.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { inBackground } from './background.js';
import { sendEmail, storefrontLink, type EmailSettings } from './email.js';
import { brandEmail } from './emailTemplates.js';
import type { AppConfig } from '../types.js';

let settings: { email: EmailSettings | null; siteUrl: string; production: boolean } = { email: null, siteUrl: '', production: false };
let secret: Buffer = randomBytes(32);

/** Called by createApp. */
export function useBrandEmails(config: Pick<AppConfig, 'email' | 'siteUrl' | 'secureCookies' | 'jwtSecret'>) {
  settings = { email: config.email, siteUrl: config.siteUrl, production: config.secureCookies };
  secret = createHmac('sha256', config.jwtSecret).update('greenfarm-brand-pay').digest();
}

/** "<advert id>.<key>", what the private link carries. */
export const payCode = (id: unknown) => `${String(id)}.${createHmac('sha256', secret).update(String(id)).digest('base64url')}`;
/** The advert's id behind a code, or null when the code isn't ours. */
export function readPayCode(code: unknown) {
  if (typeof code !== 'string' || !/^[a-f\d]{24}\.[\w-]{43}$/.test(code)) return null;
  const id = code.slice(0, 24);
  return timingSafeEqual(Buffer.from(code), Buffer.from(payCode(id))) ? id : null;
}
const PAGE = '/promote-your-brand';
/** Null when the site's public address isn't set up properly. */
export const payPage = () => storefrontLink(settings.siteUrl, settings.production, `${PAGE}/pay`);
export const payLink = (id: unknown) => storefrontLink(settings.siteUrl, settings.production, `${PAGE}/pay#${payCode(id)}`);
/** The request form itself: who gets this link has seen the page that explains it. */
export const requestPage = () => storefrontLink(settings.siteUrl, settings.production, `${PAGE}/start`);
export const brandEmailsOn = () => settings.email !== null;

export interface BrandContact { name: string; email: string }
/** Sends in the background. @returns the task (tests await it), or undefined when email isn't set up. */
export function emailBrand(to: BrandContact, message: { subject: string; lines: string[]; button?: { label: string; link: string | null } }) {
  const { email } = settings;
  if (!email || !to.email) return;
  return inBackground('Brand email', () => sendEmail(email, brandEmail({ to: to.email, name: to.name.trim().split(/\s+/)[0] ?? '', ...message })));
}
