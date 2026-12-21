/**
 * "Needs Your Attention" (components/dashboard/ActionCenter.tsx): what the server sends and the small rules for showing
 * it. Module: utils. The server (backend services/actionCenter.ts) decides every item from the business records, for
 * the signed-in account only; this file only words and places them.
 * - Statuses: pending (someone has to act), in-progress (started, not finished), resolved (finished in the last days,
 *   shown as "Attended to").
 * - Times read as "5 min ago" / "3 h ago" / "2 days ago", with the full date for screen readers and on hover.
 * - Links: admin and rider items carry full addresses; seller items are relative to the workspace ("orders/<id>").
 */

export const TASK_STATUSES = ["pending", "in-progress", "resolved"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export interface ActionItem {
  id: string;
  kind: string;
  status: TaskStatus;
  urgent: boolean;
  title: string;
  description: string;
  reference: string;
  /** ISO time it entered this status. */
  at: string;
  handledBy?: string;
  note?: string;
  action?: { label: string; to: string };
}
export interface ActionList {
  status: TaskStatus;
  counts: Record<TaskStatus, number>;
  items: ActionItem[];
  unread: number;
  recentDays: number;
}

/** Items on the front page, and the most "View all" shows (the server's DEFAULT_LIMIT and MAX_LIMIT). */
export const SHOWN = 6;
export const MOST = 50;

export const statusLabel: Record<TaskStatus, string> = { pending: "Pending", "in-progress": "In progress", resolved: "Attended to" };

/** What an empty tab says. */
export function emptyText(status: TaskStatus, recentDays = 7) {
  if (status === "pending") return "You're all caught up. No pending tasks need your attention.";
  if (status === "in-progress") return "Nothing is in progress right now.";
  return `Nothing was attended to in the last ${recentDays} days.`;
}

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", then the date. A future time (a pre-order date) reads the same way ahead. */
export function timeAgo(iso: string, now = Date.now()) {
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return "";
  const minutes = Math.round((now - at) / 60_000);
  const ahead = minutes < 0, size = Math.abs(minutes);
  const say = (text: string) => (ahead ? `in ${text}` : `${text} ago`);
  if (size < 1) return "just now";
  if (size < 60) return say(`${size} min`);
  const hours = Math.round(size / 60);
  if (hours < 24) return say(`${hours} h`);
  const days = Math.round(hours / 24);
  if (days === 1) return ahead ? "tomorrow" : "yesterday";
  if (days < 30) return say(`${days} days`);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(at);
}

/** The full time, for screen readers and the tooltip. */
export const fullTime = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

/**
 * Where an item's button goes.
 * @param base the seller workspace address ("/seller/<slug>"), for the seller's relative links; ignored for full ones.
 */
export function actionLink(to: string, base?: string) {
  if (to.startsWith("/") || !base) return to.startsWith("/") ? to : `/${to}`;
  return `${base.replace(/\/$/, "")}/${to}`;
}

/** The line under each item: the record, when, and who handled it. */
export function metaLine(item: ActionItem, now = Date.now()) {
  return [item.reference, timeAgo(item.at, now), item.handledBy && `by ${item.handledBy}`].filter(Boolean).join(" · ");
}
