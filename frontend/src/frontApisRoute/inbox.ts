/**
 * Notification Center API: the shapes shared by the seller and management inboxes, and management's calls.
 * Module: frontApisRoute. Seller calls live in vendors.ts (sellerApi.notifications…), under the seller workspace.
 * Backend: services/notificationInbox.ts (kinds, counts, search), controllers/vendorNotificationsController.ts and
 * controllers/notificationController.ts (GET /api/admin/notifications/inbox).
 * The server picks the notices from the signed-in account; the browser only says which kind, words or page it wants.
 */
import { apiRequest } from "./client";

export interface InboxNotice {
  _id: string;
  title: string;
  message: string;
  type: string;
  link: string;
  createdAt: string;
  sequence: number;
  /** orders, store, earnings… (the server's own grouping); "system" for anything else. */
  kind: string;
  isRead: boolean;
  actionRequired?: boolean;
}
export interface InboxCounts { all: number; unread: number; kinds: Record<string, { total: number; unread: number }> }
export interface InboxPage<Notice extends InboxNotice = InboxNotice> {
  notifications: Notice[];
  unreadCount: number;
  counts: InboxCounts;
  nextBefore: number | null;
}
export interface InboxFilter { kind?: string | null; unread?: boolean; q?: string; before?: number | null }

/** "?kind=orders&unread=1&q=rice&before=40", leaving out what isn't set. */
export function inboxQuery({ kind, unread, q, before }: InboxFilter) {
  const query = new URLSearchParams();
  if (kind) query.set("kind", kind);
  if (unread) query.set("unread", "1");
  if (q?.trim()) query.set("q", q.trim());
  if (before) query.set("before", String(before));
  const text = query.toString();
  return text ? `?${text}` : "";
}

const json = (method: string, body: object) => ({ method, body: JSON.stringify(body) });
const root = "/admin/notifications";

/** The signed-in administrator's own notices (the same ones as their bell). */
export const adminInboxApi = {
  list: (filter: InboxFilter = {}) => apiRequest<InboxPage>(`${root}/inbox${inboxQuery(filter)}`),
  read: (id: string) => apiRequest<{ unreadCount: number }>(`${root}/${encodeURIComponent(id)}/read`, json("PATCH", {})),
  unread: (id: string) => apiRequest<{ unreadCount: number }>(`${root}/${encodeURIComponent(id)}/unread`, json("PATCH", {})),
  readAll: () => apiRequest<{ unreadCount: number }>(`${root}/read-all`, json("PATCH", { all: true })),
  dismiss: (ids: string[]) => apiRequest<{ unreadCount: number }>(`${root}/dismiss`, json("PATCH", { ids })),
};
