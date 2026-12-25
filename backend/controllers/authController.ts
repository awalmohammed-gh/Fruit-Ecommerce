/** Session endpoints for customers and platform operators. Each identity uses its existing cookie audience. */
import bcrypt from "bcryptjs";
import type { Request, Response } from "express";
import User, { safeUser } from "../models/User.js";
import AdminSettings, { type AdminSettingsDocument } from "../models/AdminSettings.js";
import * as validate from "../middleware/validate.js";
import { HttpError, NOT_FOUND_MESSAGE } from "../middleware/errors.js";
import { signInGuard, signInLock } from "../middleware/rateLimit.js";
import {
  startSession,
  endSession,
  endAllSessions,
  signOutEverywhere,
  isAdminEmail,
  isAdminEntry,
  authenticateAdmin,
  UNKNOWN_ACCOUNT_HASH,
  adminProfile,
  adminVersion,
  restoreAdmin,
  restoreCustomer,
} from "../middleware/auth.js";
import { revokeResetTokens } from "../services/passwordReset.js";
import { deviceLabel } from "../services/deviceLabel.js";
import { notifyAdmin, notifyAdminSignIn } from "../services/notifications.js";
import { staleTwoStepNoticed, twoStepStatus, useCode } from "../services/twoStep.js";
import { sendEmail, storefrontLink } from "../services/email.js";
import { twoStepResetEmail } from "../services/emailTemplates.js";
import { WRONG_CODE } from "./twoStepController.js";
import type { AppConfig } from "../types.js";

export function authController(config: AppConfig) {
  // Failed sign-ins: per account from one address, and per account from everywhere (middleware/rateLimit.ts).
  const signIns = signInGuard("sign-in", config.loginLockout, config.accountLockout);
  // Wrong current passwords while signed in, per account (only someone with the session can try).
  const attempts = signInLock("sign-in", config.loginLockout);
  /** Counts a wrong admin password or code, and refuses the sign-in. */
  async function refuseAdmin(req: Request, email: string, message: string): Promise<never> {
    const locked = await signIns.fail(req, `admin:${email}`);
    // Only for the real admin email, so guessing at made-up emails can't fill the admin's bell.
    if (isAdminEmail(config, email) && (locked.addressLocked || locked.accountLocked)) await notifyAdmin("systemAlerts", {
      title: "Admin sign-in locked",
      message: locked.accountLocked
        ? "Too many wrong passwords or codes were entered for the admin account from several places. Admin sign-in is paused for up to 15 minutes."
        : "Too many wrong passwords or codes were entered for the admin account from one place. Sign-in from there is paused for up to 15 minutes.",
    }).catch(() => console.error("Unable to record the admin sign-in alert"));
    throw new HttpError(401, message);
  }
  /**
   * Tells the owner that an administrator's second step was switched off by new sign-in settings: in the bell, and by email
   * when email is set up. Neither stops the sign-in when it fails; the failure is logged without details.
   */
  async function tellStepReset(email: string) {
    const security = "/admin/settings?section=security";
    await notifyAdmin("systemAlerts", {
      title: "Second sign-in step switched off",
      message: `The second step of ${email} was switched off because the server's sign-in settings changed. Turn it on again; if you didn't change them, change the admin password now.`,
      link: security,
    }).catch(() => console.error("Unable to record the two-step reset alert"));
    if (config.email && config.admin) await sendEmail(config.email, twoStepResetEmail({
      to: config.admin.email, account: email, link: storefrontLink(config.siteUrl, config.secureCookies, security),
    })).catch(() => console.error("Unable to send the two-step reset email"));
  }
  /** The alert for a finished admin sign-in. When it can't be saved that is logged, and the sign-in still goes ahead. */
  const tellSignIn = (req: Request, account: AdminSettingsDocument) =>
    notifyAdminSignIn(account, deviceLabel(req.get("user-agent"))).catch(() => console.error("The admin sign-in alert could not be saved"));
  return {
    register: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const email = validate.email(req.body);
      const password = validate.password(req.body);
      const fields = validate.profile(req.body);
      if (isAdminEmail(config, email) || (await User.exists({ email })))
        throw new HttpError(409, "This email is already registered");
      const user = await User.create({ ...fields, email, password });
      await startSession(res, config, "customer", user._id, user.tokenVersion);
      res.status(201).json({ message: "Account created", user: safeUser(user) });
    },
    login: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const email = validate.email(req.body);
      const password = validate.password(req.body, "password", false);
      const key = `customer:${email}`;
      await signIns.check(req, res, key);
      // Customers only. The admin credentials are not accepted here; the admin signs in at the ADMIN_LOGIN_PATH address.
      const user = await User.findOne({ email }).select("+password +tokenVersion");
      const matches = await bcrypt.compare(password, user?.password ?? UNKNOWN_ACCOUNT_HASH);
      if (!user || !matches) {
        await signIns.fail(req, key);
        throw new HttpError(401, "Email or password is incorrect");
      }
      await signIns.clear(req, key);
      if (!user.isActive) throw new HttpError(403, "This account is inactive");
      await startSession(res, config, "customer", user._id, user.tokenVersion);
      res.json({ message: "Signed in", user: safeUser(user) });
    },
    // Whether an address is the admin sign-in page. The same 404 as an unknown route when it isn't.
    adminEntry: (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      if (!isAdminEntry(config, req.body.path)) throw new HttpError(404, NOT_FOUND_MESSAGE);
      res.json({ entry: true });
    },
    adminLogin: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const email = validate.email(req.body);
      const password = validate.password(req.body, "password", false);
      const key = `admin:${email}`;
      await signIns.check(req, res, key);
      const identity = await authenticateAdmin(config, email, password);
      if (!identity) return refuseAdmin(req, email, "Admin email or password is incorrect");
      // A step switched off by new sign-in settings on the server (the way back in after losing the phone): the owner is
      // told once, by bell and email, so a change they didn't make doesn't go unnoticed.
      if (await staleTwoStepNoticed(config, email)) await tellStepReset(email);
      // The second step, when this administrator turned it on. The form sends the password again with the code, so nothing
      // is signed in, stored or handed out between the two. Failures are only cleared once both are right.
      const twoStepOn = (await twoStepStatus(config, email)).on;
      if (twoStepOn) {
        const code = validate.text(req.body, "code", { max: 20 });
        if (!code) return void res.json({ needsCode: true });
        const used = await useCode(config, email, code);
        if (!used) return refuseAdmin(req, email, WRONG_CODE);
        if (used === "backup") await notifyAdmin("systemAlerts", { title: "Backup code used", message: "An administrator signed in with a backup code. Each code works once." })
          .catch(() => console.error("Unable to record the backup code alert"));
      }
      await signIns.clear(req, key);
      if (identity.kind === 'platform-admin') {
        const account = await AdminSettings.findOneAndUpdate({
          _id: identity.account._id, isActive: true, 'managed.tokenVersion': identity.version,
        }, { $set: { lastLoginAt: new Date() } }, { returnDocument: 'after' });
        if (!account) throw new HttpError(401, 'Admin email or password is incorrect');
        await startSession(res, config, 'admin', account._id, identity.version);
        await tellSignIn(req, account);
        return void res.json({ message: 'Signed in', admin: adminProfile(config, account, 'platform-admin', twoStepOn) });
      }
      const account = await AdminSettings.findOneAndUpdate({ email: config.admin!.email }, {
        $set: { lastLoginAt: new Date() }, $setOnInsert: { bootstrapVersion: adminVersion(config) },
      }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true });
      await startSession(res, config, 'admin', 'admin', identity.version);
      await tellSignIn(req, account);
      res.json({ message: "Signed in", admin: adminProfile(config, account, 'super-admin', twoStepOn) });
    },
    // Restores the admin after a refresh; null when this browser has no admin sign-in.
    adminCurrent: async (req: Request, res: Response) => {
      res.json({ admin: await restoreAdmin(req, res, config) });
    },
    // Each sign-out ends only that account type's sign-in and clears only its cookie.
    adminLogout: async (req: Request, res: Response) => {
      await endSession(req, res, config, "admin");
      res.json({ message: "Signed out" });
    },
    // Every device at once, for a lost phone or a shared computer. Needs no password: it only takes access away.
    adminLogoutEverywhere: (req: Request, res: Response) => signOutEverywhere(res, config, "admin", req.admin._id),
    logoutEverywhere: (req: Request, res: Response) => signOutEverywhere(res, config, "customer", req.user._id),
    logout: async (req: Request, res: Response) => {
      await endSession(req, res, config, "customer");
      res.json({ message: "Signed out" });
    },
    // Restores the customer after a refresh; null when this browser has no customer sign-in.
    current: async (req: Request, res: Response) => {
      const user = await restoreCustomer(req, res, config);
      res.json({ user: user ? safeUser(user) : null });
    },
    updateProfile: async (req: Request, res: Response) => {
      const fields = validate.profile(req.body, true);
      if (!Object.keys(fields).length)
        throw new HttpError(400, "There are no changes to save");
      Object.assign(req.user, fields);
      await req.user.save();
      res.json({ message: "Profile updated", user: safeUser(req.user) });
    },
    changePassword: async (req: Request, res: Response) => {
      validate.bodyObject(req.body);
      const currentPassword = validate.password(req.body, "currentPassword", false);
      const newPassword = validate.password(req.body, "newPassword");
      const key = `password:${String(req.user._id)}`;
      await attempts.check(res, key);
      const user = await User.findById(req.user._id).select("+password +tokenVersion");
      if (!user || !user.isActive) throw new HttpError(401, "Please sign in again");
      if (!(await bcrypt.compare(currentPassword, user.password))) {
        await attempts.fail(key);
        throw new HttpError(400, "Current password is incorrect");
      }
      await attempts.clear(key);
      if (currentPassword === newPassword) throw new HttpError(400, "Choose a different new password");
      user.password = newPassword;
      user.tokenVersion += 1;
      await user.save();
      // Sign out every other browser and device, then give this one a fresh sign-in. Any password reset link
      // sent before the change stops working too.
      await Promise.all([endAllSessions("customer", user._id), revokeResetTokens("customer", user._id)]);
      await startSession(res, config, "customer", user._id, user.tokenVersion);
      res.json({ message: "Password changed. Other sessions have been signed out.", user: safeUser(user) });
    },
  };
}
