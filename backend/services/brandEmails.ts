/**
 * Emails to brands about their adverts, and the two private links of each advert: to pay (2026-12-22) and to see its
 * results (2026-12-25).
 * Module: brand advertising (BRAND_ADVERTISING.md). Used by services/brandAdverts.ts, brandPay.ts and brandResults.ts, after their
 * changes are saved (services/afterCommit.ts), so a mail problem never undoes anything.
 *
 * The link is /promote-your-brand/pay#<advert id>.<key>. The key is worked out from the server's secret and the id, so
 * nothing about it is stored, staff can send the same link again, and nobody can guess another advert's. It sits after
 * the #, which browsers never send to a server, so it isn't in any log. It opens only that advert's payment page: what
 * it is, its price and its days, never contact details. A new server secret makes old links stop working.
 *
 * The results link, /promote-your-brand/results#<advert id>.<key>, works the same way with a secret of its own, so one
 * link never opens the other page. Its key also contains the campaign's resultsNumber: raising that number makes the old
 * link stop working, for when it reached the wrong person.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { inBackground } from './background.js';
import { sendEmail, storefrontLink, type EmailSettings } from './email.js';
import { brandEmail } from './emailTemplates.js';
import type { AppConfig } from '../types.js';

let settings: { email: EmailSettings | null; siteUrl: string; production: boolean } = { email: null, siteUrl: '', production: false };
let secrets = { pay: randomBytes(32), results: randomBytes(32) };

/** Called by createApp. */
export function useBrandEmails(config: Pick<AppConfig, 'email' | 'siteUrl' | 'secureCookies' | 'jwtSecret'>) {
  settings = { email: config.email, siteUrl: config.siteUrl, production: config.secureCookies };
  const own = (use: string) => createHmac('sha256', config.jwtSecret).update(use).digest();
  secrets = { pay: own('greenfarm-brand-pay'), results: own('greenfarm-brand-results') };
}

const sign = (secret: Buffer, text: string) => createHmac('sha256', secret).update(text).digest('base64url');
const same = (one: string, two: string) => one.length === two.length && timingSafeEqual(Buffer.from(one), Buffer.from(two));
/** The id in front of a code that looks like ours; whether its key is right still has to be checked. */
export const idInCode = (code: unknown) => typeof code === 'string' && /^[a-f\d]{24}\.[\w-]{43}$/.test(code) ? code.slice(0, 24) : null;

/** "<advert id>.<key>", what the private link carries. */
export const payCode = (id: unknown) => `${String(id)}.${sign(secrets.pay, String(id))}`;
/** The advert's id behind a code, or null when the code isn't ours. */
export function readPayCode(code: unknown) {
  const id = idInCode(code);
  return id && same(code as string, payCode(id)) ? id : null;
}
/** The same for the results page; `number` is the campaign's resultsNumber. */
export const resultsCode = (id: unknown, number: number) => `${String(id)}.${sign(secrets.results, `${String(id)}.${number}`)}`;
export const isResultsCode = (code: unknown, id: unknown, number: number) => typeof code === 'string' && same(code, resultsCode(id, number));
const PAGE = '/promote-your-brand';
/** Null when the site's public address isn't set up properly. */
export const payPage = () => storefrontLink(settings.siteUrl, settings.production, `${PAGE}/pay`);
export const payLink = (id: unknown) => storefrontLink(settings.siteUrl, settings.production, `${PAGE}/pay#${payCode(id)}`);
export const resultsLink = (id: unknown, number: number) => storefrontLink(settings.siteUrl, settings.production, `${PAGE}/results#${resultsCode(id, number)}`);
/** The request form itself: who gets this link has seen the page that explains it. */
export const requestPage = () => storefrontLink(settings.siteUrl, settings.production, `${PAGE}/start`);
export const brandEmailsOn = () => settings.email !== null;

export interface BrandContact { name: string; email: string }
/** Sends in the background. @returns the task (tests await it), or undefined when email isn't set up. */
export function emailBrand(to: BrandContact, message: Omit<Parameters<typeof brandEmail>[0], 'to' | 'name'>) {
  const { email } = settings;
  if (!email || !to.email) return;
  return inBackground('Brand email', () => sendEmail(email, brandEmail({ to: to.email, name: to.name.trim().split(/\s+/)[0] ?? '', ...message })));
}
