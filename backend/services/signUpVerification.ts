import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../middleware/errors.js';

/**
 * Email codes for new customer accounts (controllers/signUpController.ts).
 *
 * A code is 6 random digits (crypto.randomInt). It is stored only as an HMAC keyed with the server's secret, so a
 * copy of the database doesn't reveal it: with just a million possible codes, a plain hash could be reversed
 * by trying them all. A code works for CODE_MINUTES and allows MAX_ATTEMPTS wrong tries; then a new one is needed.
 */
export const CODE_MINUTES = 10;
export const MAX_ATTEMPTS = 5;
// The wait before another code can be emailed to the same address.
export const RESEND_SECONDS = 60;
const CODE_PATTERN = /^\d{6}$/;

export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

export const hashCode = (secret: string, email: string, code: string) =>
  createHmac('sha256', secret).update(`sign-up:${email}:${code}`).digest('hex');

export function codeMatches(secret: string, email: string, code: string, storedHash: string) {
  const expected = Buffer.from(storedHash, 'hex');
  const actual = Buffer.from(hashCode(secret, email, code), 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** The code as typed, with spaces and dashes removed ("123 456" works); a 400 unless it is 6 digits. */
export function readCode(value: unknown) {
  const code = typeof value === 'string' ? value.replace(/[\s-]/g, '') : '';
  if (!CODE_PATTERN.test(code)) throw new HttpError(400, 'Enter the 6-digit code from the email');
  return code;
}

/**
 * Why a code can't be used. "restart" means there is no sign-up waiting for this address (never started, or
 * finished long ago), and "changed" that the form was sent again with another password after this one, perhaps by
 * somebody else; both need the form filled in again. The others need only a new code.
 */
export type CodeProblem = 'restart' | 'changed' | 'expired' | 'locked' | 'wrong';
const PROBLEMS: Record<Exclude<CodeProblem, 'wrong'>, string> = {
  restart: "We couldn't find a sign-up waiting for this email. Please fill in the form again.",
  changed: 'The details for this email were changed after you filled in the form. Please fill in the form again.',
  expired: 'This code has expired. Please send a new one.',
  locked: 'Too many wrong codes were entered. Please send a new code.',
};
export function codeProblem(reason: CodeProblem, triesLeft = 0) {
  const message = reason !== 'wrong' ? PROBLEMS[reason]
    : `That code isn't right. You have ${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left.`;
  return new HttpError(400, message, { reason });
}
