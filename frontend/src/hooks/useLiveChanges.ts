/**
 * useLiveChanges(source, area, onChange): runs `onChange` when someone else changes `area` (phase 1: orders), so the
 * screen can load its data again without a refresh. Module: hooks; used by the admin and seller order screens, their
 * dashboards and sidebars. The watching itself is utils/liveChanges.ts: one small check every 10 seconds per
 * signed-in person while the tab is visible, shared by every screen that listens.
 *
 * Sources (who is asking; the server decides which areas they may see):
 * - adminLive(adminId): the operator's marks, GET /api/admin/overview/changes;
 * - sellerLive(slug): one business's marks for this member, GET /api/vendors/:slug/changes.
 * Pass null to listen to nothing (signed out, or no duty that covers the area): then nothing is asked.
 *
 * `onChange` should reload data, never reset what someone is typing: screens pass their useResource reload, which keeps
 * the current data on screen while the new answer loads.
 */
import { useEffect, useRef } from "react";
import { platformAdminApi } from "../frontApisRoute/platformAdmin";
import { sellerApi } from "../frontApisRoute/vendors";
import { changeWatcher, type ChangeMarks, type LiveArea } from "../utils/liveChanges";

export interface LiveSource { key: string; load: () => Promise<ChangeMarks> }

/** The admin duties whose screens follow orders (the server sends the orders mark to these, and the Super Admin). */
export const ORDER_DUTIES = ["orders:read", "orders:write", "delivery:read", "delivery:write", "finance:read", "finance:write"];

/** The signed-in operator's change marks. */
export const adminLive = (adminId: string | null | undefined): LiveSource | null =>
  adminId ? { key: `admin:${adminId}`, load: () => platformAdminApi.changes().then((answer) => answer.changes) } : null;

/** One business's change marks, for the signed-in member. */
export const sellerLive = (slug: string | null | undefined): LiveSource | null =>
  slug ? { key: `seller:${slug}`, load: () => sellerApi.changes(slug).then((answer) => answer.changes) } : null;

export function useLiveChanges(source: LiveSource | null, area: LiveArea, onChange: () => void) {
  const latest = useRef({ onChange, load: source?.load });
  useEffect(() => { latest.current = { onChange, load: source?.load }; });
  const key = source?.key ?? null;
  useEffect(() => {
    if (key === null) return;
    const watcher = changeWatcher(key, () => latest.current.load?.() ?? Promise.resolve({}));
    return watcher.subscribe(area, () => latest.current.onChange());
  }, [key, area]);
}
