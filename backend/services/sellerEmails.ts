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
 */
import type { Types } from 'mongoose';
import User from '../models/User.js';
import { inBackground } from './background.js';
import { sendEmail, storefrontLink, type EmailSettings } from './email.js';
import { sellerDecisionEmail, type SellerDecision } from './emailTemplates.js';
import type { AppConfig } from '../types.js';

interface Settings { email: EmailSettings | null; siteUrl: string; production: boolean }
let settings: Settings = { email: null, siteUrl: '', production: false };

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
    const path = decision === 'rejected' ? '/sell/apply' : `/seller/${encodeURIComponent(vendor.slug)}`;
    await sendEmail(email, sellerDecisionEmail({
      to, name: owner?.fullName?.trim().split(/\s+/)[0] ?? '', business: vendor.name, decision, reason,
      link: storefrontLink(settings.siteUrl, settings.production, path),
    }));
  });
}
