/**
 * Emails to a seller's owner about GreenFarm's decisions (Seller Center Phase C). Module: seller onboarding.
 * Called by controllers/vendorController.ts (the admin status change) after its transaction commits: approval,
 * rejection (with GreenFarm's note), suspension and reinstatement. Reopening an application sends nothing.
 * Depends on services/email.ts, emailTemplates.ts sellerDecisionEmail and background.ts.
 *
 * The address is the owner's current account email (looked up by the vendor's ownerId), falling back to the email the
 * business registered with; inactive accounts get nothing. Emails go out in the background, so a mail problem never
 * blocks or undoes the decision, and nothing about the decision is logged beyond the failure message. Links point at
 * the configured public site address (storefrontLink), never the request's Host header.
 *
 * Seller onboarding redesign: sendApplicationEmail tells an applicant that their application was received or
 * resubmitted, that corrections are needed (with the sections), that it was rejected (with the reason), or that it
 * was approved ("Access Seller Dashboard"). Callers send these only after their transaction commits, so a mail
 * failure never undoes a submission or a decision. sellerEmailSettings lets the application controller send the
 * email-confirmation code and tells it whether email can be sent at all.
 */
import type { Types } from 'mongoose';
import User from '../models/User.js';
import { inBackground } from './background.js';
import { sendEmail, storefrontLink, type EmailSettings } from './email.js';
import { sellerDecisionEmail, sellerMoneyEmail, type SellerDecision } from './emailTemplates.js';
import type { AppConfig } from '../types.js';

interface Settings { email: EmailSettings | null; siteUrl: string; production: boolean }
let settings: Settings = { email: null, siteUrl: '', production: false };

/** The current email settings (null email when delivery isn't configured). */
export const sellerEmailSettings = () => settings;

/** Called by createApp: where emails go out from, and the site address their links point at. */
export function useSellerEmails(config: Pick<AppConfig, 'email' | 'siteUrl' | 'secureCookies'>) {
  settings = { email: config.email, siteUrl: config.siteUrl, production: config.secureCookies };
}

/** The decision a status change means for the seller, or null when it sends no email. */
export function sellerDecision(from: string, to: string): SellerDecision | null {
  if (to === 'approved') return from === 'suspended' ? 'reinstated' : 'approved';
  if (to === 'rejected' || to === 'suspended') return to;
  return null;
}

interface DecidedVendor { name: string; slug: string; ownerId?: Types.ObjectId | null; registrationEmail?: string | null }

/**
 * Sends the decision email in the background. A rejected applicant is sent to /sell/apply to update and resubmit;
 * everyone else to their Seller Center page.
 * @returns the background task (tests await it), or undefined when email isn't set up.
 */
export function sendSellerDecision(vendor: DecidedVendor, decision: SellerDecision, reason?: string) {
  const email = settings.email;
  if (!email) return;
  return inBackground(`Seller decision email (${decision})`, async () => {
    const owner = vendor.ownerId ? await User.findById(vendor.ownerId).select('email fullName isActive').lean() : null;
    if (owner && owner.isActive === false) return;
    const to = owner?.email ?? vendor.registrationEmail;
    if (!to) return;
    // A turned-down business reads GreenFarm's note on the Seller Center status page.
    const path = decision === 'rejected' ? '/sell/status' : `/seller/${encodeURIComponent(vendor.slug)}`;
    await sendEmail(email, sellerDecisionEmail({
      to, name: owner?.fullName?.trim().split(/\s+/)[0] ?? '', business: vendor.name, decision, reason,
      link: storefrontLink(settings.siteUrl, settings.production, path),
    }));
  });
}

/** Emails a seller's owner about money or their team (services/sellerNotices.ts). Call it in the background; a failure is thrown to it. */
export async function sendSellerOwnerEmail(vendor: DecidedVendor, notice: { title: string; message: string; more?: string[] | undefined; page?: string | undefined }) {
  const email = settings.email;
  if (!email) return;
  const owner = vendor.ownerId ? await User.findById(vendor.ownerId).select('email fullName isActive').lean() : null;
  const to = owner?.email ?? vendor.registrationEmail;
  if (!to || owner?.isActive === false) return;
  await sendEmail(email, sellerMoneyEmail({
    to, name: owner?.fullName?.trim().split(/\s+/)[0] ?? '', business: vendor.name, heading: notice.title, lines: [notice.message, ...(notice.more ?? [])],
    link: storefrontLink(settings.siteUrl, settings.production, `/seller/${encodeURIComponent(vendor.slug)}/${notice.page ?? 'earnings'}`),
  }));
}

interface ApplicationForEmail {
  userId: Types.ObjectId;
  reference?: string | null;
  account?: { email?: string | null } | null;
  business?: { name?: string | null } | null;
}

/**
 * Emails the applicant about their application, in the background (after the caller's transaction has committed).
 * The address is the applicant's current account email; inactive accounts get nothing.
 * @param decision received | resubmitted | changes-requested | rejected | approved
 * @param extra reason (rejection or the change request's message), sections (labels to correct), vendorSlug (approval
 *   links to the new seller dashboard; everything else links to /sell/status).
 * @returns the background task (tests await it), or undefined when email isn't set up.
 */
export function sendApplicationEmail(application: ApplicationForEmail, decision: SellerDecision,
  extra: { reason?: string; sections?: string[]; vendorSlug?: string } = {}) {
  const email = settings.email;
  if (!email) return;
  return inBackground(`Seller application email (${decision})`, async () => {
    const user = await User.findById(application.userId).select('email fullName isActive').lean();
    if (!user || user.isActive === false) return;
    const path = decision === 'approved' && extra.vendorSlug ? `/seller/${encodeURIComponent(extra.vendorSlug)}` : '/sell/status';
    await sendEmail(email, sellerDecisionEmail({
      to: user.email, name: user.fullName?.trim().split(/\s+/)[0] ?? '', business: application.business?.name || 'your business',
      decision, reason: extra.reason, sections: extra.sections, reference: application.reference ?? undefined,
      link: storefrontLink(settings.siteUrl, settings.production, path),
    }));
  });
}
