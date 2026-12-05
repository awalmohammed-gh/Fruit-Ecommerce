// The invitation to become a delivery partner: when it may appear, and what each answer means.
// Only the next time it may appear is kept on the device (localStorage), never anything about the visitor.

const KEY = "greenfarm.partner-invite";
const MINUTE = 60 * 1000;

/** Time spent in the app (while the page is visible) before the invitation appears. */
export const SHOW_AFTER_MS = 3 * MINUTE;
/** "Remind me later" brings it back after a random 8 to 10 minutes. */
export const REMIND_MIN_MS = 8 * MINUTE;
export const REMIND_MAX_MS = 10 * MINUTE;

export type InviteAnswer = "apply" | "not-now" | "later";

/** The start of the next calendar day on this device. */
export function startOfNextDay(now: number) {
  const day = new Date(now);
  day.setHours(24, 0, 0, 0);
  return day.getTime();
}

/** When the invitation may appear again after an answer. `random` is 0 to 1 (Math.random). */
export function nextInvite(answer: InviteAnswer, now: number, random: number) {
  // Apply: they're on their way to the form; if they don't finish it, ask again tomorrow.
  // (Sending an application, or signing in as a partner, stops it for good: see `stopPartnerInvite`.)
  if (answer === "later") return now + REMIND_MIN_MS + Math.round(Math.min(Math.max(random, 0), 1) * (REMIND_MAX_MS - REMIND_MIN_MS));
  return startOfNextDay(now);
}

/** Stored value: the time it may appear again, or "never". Anything unreadable counts as "may appear". */
export function parseInvite(stored: string | null): number | "never" {
  if (stored === "never") return "never";
  const at = Number(stored);
  return Number.isFinite(at) && at > 0 ? at : 0;
}

/** Due: the visitor has been here long enough, and any earlier answer has run its course. */
export function inviteDue(stored: string | null, now: number, visibleMs: number) {
  const until = parseInvite(stored);
  return until !== "never" && now >= until && visibleMs >= SHOW_AFTER_MS;
}

export function readPartnerInvite(): string | null {
  try { return window.localStorage.getItem(KEY); } catch { return null; }
}

export function answerPartnerInvite(answer: InviteAnswer, now = Date.now()) {
  try { window.localStorage.setItem(KEY, String(nextInvite(answer, now, Math.random()))); } catch { /* Storage blocked: it may ask again on the next visit. */ }
}

/** Never again on this device: an application was sent, or a delivery partner signed in here. */
export function stopPartnerInvite() {
  try { window.localStorage.setItem(KEY, "never"); } catch { /* Storage blocked. */ }
}

export const PARTNER_INVITE_KEY = KEY;
