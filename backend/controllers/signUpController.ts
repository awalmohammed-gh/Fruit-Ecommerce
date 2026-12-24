/**
 * Customer sign-up with email verification. Module: customer authentication.
 * Reached through the public auth routes (register, verify, resend; see the summary below). Each email address
 * also has its own allowance for sending codes, so the form can't be used to flood someone's inbox.
 * The details wait in PendingSignup (with the password already hashed) until the emailed code is confirmed;
 * only then is a User created and a customer session started (middleware/auth.ts). The platform super
 * admin's email can never be registered as a customer.
 * Sellers apply with this same customer account (controllers/vendorOnboardingController.ts), so there is no
 * separate vendor sign-up.
 */
import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Request, Response } from "express";
import User, { safeUser } from "../models/User.js";
import PendingSignup from "../models/PendingSignup.js";
import * as validate from "../middleware/validate.js";
import { HttpError } from "../middleware/errors.js";
import { allowance } from "../middleware/rateLimit.js";
import { isAdminEmail, startSession } from "../middleware/auth.js";
import { sendEmail } from "../services/email.js";
import { signUpCodeEmail } from "../services/emailTemplates.js";
import {
  CODE_MINUTES,
  MAX_ATTEMPTS,
  RESEND_SECONDS,
  codeMatches,
  codeProblem,
  hashCode,
  newCode,
  readCode,
} from "../services/signUpVerification.js";
import type { AppConfig } from "../types.js";
import { safeMessage } from "../services/securityLog.js";

const UNAVAILABLE =
  "Creating an account isn't available right now. Please try again later.";
const NOT_SENT =
  "We couldn't send the code to this email. Please check the address and try again.";
const TAKEN = "This email is already registered";
const addressKey = (email: string) =>
  createHash("sha256").update(email).digest("hex");
const firstName = (fullName: string) => fullName.trim().split(/\s+/)[0] ?? "";

/**
 * Customer sign-up with an email code, so every account belongs to someone who can read mail at its address:
 *   POST /api/auth/register         { fullName, email, phone?, password }  emails a 6-digit code (202)
 *   POST /api/auth/register/verify  { email, code, password }              creates the account and signs in (201)
 *   POST /api/auth/register/resend  { email }                              emails a new code
 *
 * The password is sent again with the code and must be the one waiting. Anyone can fill in the form with somebody else's
 * email, which replaces the waiting details; without this check the owner of the email would confirm an account that has
 * the stranger's password.
 *
 * Nothing is added to the customer accounts until the code is entered: the details wait in PendingSignup.
 * Existing customers are not affected. When config.verifySignUps is off (development without email), /register
 * creates the account at once instead (authController.register).
 */
export function signUpController(config: AppConfig) {
  const emailsPerAddress = allowance(
    "sign-up-email",
    config.requestLimits.signUpEmail,
  );
  const secret = config.jwtSecret;

  // The answer the form needs to show the code step.
  const waiting = (email: string, expiresAt: Date) => ({
    message: `We sent a 6-digit code to ${email}. Enter it to finish creating your account.`,
    verification: {
      email,
      expiresAt: expiresAt.toISOString(),
      resendIn: RESEND_SECONDS,
    },
  });

  async function checkAvailable(email: string) {
    if (isAdminEmail(config, email) || (await User.exists({ email })))
      throw new HttpError(409, TAKEN);
  }
  // Seconds until another code may be emailed; 0 when one may be sent now.
  const waitAfter = (sentAt: Date) =>
    Math.max(
      0,
      Math.ceil((sentAt.getTime() + RESEND_SECONDS * 1000 - Date.now()) / 1000),
    );
  function tooSoon(res: Response, sentAt: Date) {
    const seconds = waitAfter(sentAt);
    if (!seconds) return null;
    res.set("Retry-After", String(seconds));
    return new HttpError(
      429,
      `Please wait ${seconds} second${seconds === 1 ? "" : "s"} before asking for another code.`,
    );
  }
  async function withinAllowance(res: Response, email: string) {
    if (await emailsPerAddress(addressKey(email))) return;
    res.set("Retry-After", String(60 * 60));
    throw new HttpError(
      429,
      "Several codes have already been sent to this email. Please try again in an hour.",
    );
  }
  // Sends the code; when sending fails, the record can't be used and another code may be asked for at once.
  async function deliver(
    email: string,
    fullName: string,
    code: string,
    recordId: unknown,
  ) {
    try {
      await sendEmail(
        config.email!,
        signUpCodeEmail({
          to: email,
          name: firstName(fullName),
          code,
          minutes: CODE_MINUTES,
        }),
      );
    } catch (error) {
      console.error(
        "Sign-up code email failed:",
        safeMessage(error),
      );
      await PendingSignup.updateOne(
        { _id: recordId },
        { $set: { sentAt: new Date(0), expiresAt: new Date() } },
      );
      throw new HttpError(503, NOT_SENT);
    }
  }

  return {
    start: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const email = validate.email(req.body);
      const password = validate.password(req.body);
      const fields = validate.profile(req.body);
      if (!config.email) throw new HttpError(503, UNAVAILABLE);
      await checkAvailable(email);
      const details = {
        fullName: fields.fullName!,
        phone: fields.phone ?? "",
        passwordHash: await bcrypt.hash(password, 12),
      };

      // A code went out moments ago (the form sent twice, or the customer went back to fix a detail): keep that
      // code, take the new details, and send nothing.
      const existing = await PendingSignup.findOne({ email });
      if (
        existing &&
        existing.expiresAt.getTime() > Date.now() &&
        waitAfter(existing.sentAt)
      ) {
        await PendingSignup.updateOne({ _id: existing._id }, { $set: details });
        return void res.status(202).json(waiting(email, existing.expiresAt));
      }
      await withinAllowance(res, email);
      const code = newCode();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + CODE_MINUTES * 60_000);
      const record = await PendingSignup.findOneAndUpdate(
        { email },
        {
          $set: {
            ...details,
            codeHash: hashCode(secret, email, code),
            expiresAt,
            attempts: 0,
            sentAt: now,
          },
        },
        { upsert: true, returnDocument: "after" },
      );
      await deliver(email, details.fullName, code, record._id);
      res.status(202).json(waiting(email, expiresAt));
    },

    verify: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const email = validate.email(req.body);
      const code = readCode(req.body.code);
      // Each try is counted before the code is compared, in one atomic update, so tries sent at the same moment
      // can't get past the limit.
      const record = await PendingSignup.findOneAndUpdate(
        {
          email,
          expiresAt: { $gt: new Date() },
          attempts: { $lt: MAX_ATTEMPTS },
        },
        { $inc: { attempts: 1 } },
        { returnDocument: "after" },
      ).select("+passwordHash +codeHash");
      if (!record) {
        const pending = await PendingSignup.findOne({ email }).lean();
        if (!pending) throw codeProblem("restart");
        throw codeProblem(
          pending.expiresAt.getTime() <= Date.now() ? "expired" : "locked",
        );
      }
      if (!codeMatches(secret, email, code, record.codeHash)) {
        const left = MAX_ATTEMPTS - record.attempts;
        throw left > 0 ? codeProblem("wrong", left) : codeProblem("locked");
      }
      const { password } = req.body;
      if (typeof password !== "string" || !(await bcrypt.compare(password, record.passwordHash)))
        throw codeProblem("changed");
      // Exactly one request can use the code: it removes the record, and only if the code wasn't replaced meanwhile.
      const claimed = await PendingSignup.findOneAndDelete({
        _id: record._id,
        codeHash: record.codeHash,
        passwordHash: record.passwordHash,
      });
      if (!claimed) throw codeProblem("expired");

      await checkAvailable(email);
      const user = new User({
        fullName: record.fullName,
        phone: record.phone,
        email,
        password: record.passwordHash,
        // The emailed code was just confirmed, so the address is proven (seller onboarding reads this).
        emailVerifiedAt: new Date(),
      });
      user.$locals.passwordHashed = true;
      try {
        await user.save();
      } catch (error) {
        if ((error as { code?: number }).code === 11000)
          throw new HttpError(409, TAKEN);
        throw error;
      }
      await startSession(res, config, "customer", user._id, user.tokenVersion);
      res
        .status(201)
        .json({ message: "Account created", user: safeUser(user) });
    },

    resend: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const email = validate.email(req.body);
      if (!config.email) throw new HttpError(503, UNAVAILABLE);
      const pending = await PendingSignup.findOne({ email });
      if (!pending) throw codeProblem("restart");
      const wait = tooSoon(res, pending.sentAt);
      if (wait) throw wait;
      await withinAllowance(res, email);
      const code = newCode();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + CODE_MINUTES * 60_000);
      // Conditional on the send time read above, so two requests at once send one code, not two.
      const updated = await PendingSignup.updateOne(
        { _id: pending._id, sentAt: pending.sentAt },
        {
          $set: {
            codeHash: hashCode(secret, email, code),
            expiresAt,
            attempts: 0,
            sentAt: now,
          },
        },
      );
      if (updated.modifiedCount !== 1) throw tooSoon(res, now)!;
      await deliver(email, pending.fullName, code, pending._id);
      res.json(waiting(email, expiresAt));
    },
  };
}
