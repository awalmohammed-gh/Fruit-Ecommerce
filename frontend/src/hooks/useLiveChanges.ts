/**
 * useLiveChanges(source, areas, onChange): runs `onChange` when someone else changes one of `areas` (orders, products,
 * deliveries, sellers, business), so the screen can load its data again without a refresh. Module: hooks; used by the
 * admin, seller and rider screens, their dashboards and sidebars. The watching itself is utils/liveChanges.ts: one
 * small check every 10 seconds per signed-in person while the tab is visible (every 30 for a member's own business
 * status, which rarely changes), shared by every screen that listens.
 *
 * Sources (who is asking; the server decides which areas they may see):
 * - adminLive(adminId): the operator's marks, GET /api/admin/overview/changes;
 * - sellerLive(slug): one business's marks for this member, GET /api/vendors/:slug/changes;
 * - memberLive(userId): the signed-in user's own memberships and businesses, GET /api/vendors/mine/changes (any status);
 * - riderLive(partnerId): the signed-in rider's own deliveries, GET /api/delivery/changes.
 * Pass null (or no areas) to listen to nothing (signed out, or no duty that covers the area): then nothing is asked.
 *
 * Never in the way: `onChange` should reload data (screens pass their useResource reload, which keeps the current data on
 * screen while the new answer loads), and while someone is typing in a field it waits until they leave the field. A
 * screen following several areas runs `onChange` once per check, however many of them moved.
 */
import { useEffect, useRef } from "react";
import { platformAdminApi } from "../frontApisRoute/platformAdmin";
import { sellerApi } from "../frontApisRoute/vendors";
import { deliveryApi } from "../frontApisRoute/delivery";
import { changeWatcher, isEditing, type ChangeMarks, type LiveArea } from "../utils/liveChanges";

/** Who is asking: `key` names the watcher, `load` asks the server, `every` (ms) overrides how often it asks. */
export interface LiveSource { key: string; load: () => Promise<ChangeMarks>; every?: number }

/** A member's business status (approval, suspension, role) rarely changes: asking every 30 s is enough. */
const BUSINESS_EVERY = 30_000;

/** The admin duties whose screens follow orders (the server sends the orders mark to these, and the Super Admin). */
export const ORDER_DUTIES = ["orders:read", "orders:write", "delivery:read", "delivery:write", "finance:read", "finance:write"];
/** The admin duty whose screens follow listings and stock (the server sends the products mark to it, and the Super Admin). */
export const PRODUCT_DUTIES = ["catalog:read", "catalog:write"];
/** The admin duty whose screens follow deliveries and riders. */
export const DELIVERY_DUTIES = ["delivery:read", "delivery:write"];
/** The admin duty whose screens follow seller applications and businesses. */
export const SELLER_DUTIES = ["vendors:read", "vendors:manage"];

/** The signed-in operator's change marks. */
export const adminLive = (adminId: string | null | undefined): LiveSource | null =>
  adminId ? { key: `admin:${adminId}`, load: () => platformAdminApi.changes().then((answer) => answer.changes) } : null;

/** One business's change marks, for the signed-in member. */
export const sellerLive = (slug: string | null | undefined): LiveSource | null =>
  slug ? { key: `seller:${slug}`, load: () => sellerApi.changes(slug).then((answer) => answer.changes) } : null;

/** The signed-in user's own memberships and businesses, whatever the business's status. */
export const memberLive = (userId: string | null | undefined): LiveSource | null =>
  userId ? { key: `member:${userId}`, load: () => sellerApi.mineChanges().then((answer) => answer.changes), every: BUSINESS_EVERY } : null;

/** The signed-in rider's own deliveries. */
export const riderLive = (partnerId: string | null | undefined): LiveSource | null =>
  partnerId ? { key: `rider:${partnerId}`, load: () => deliveryApi.changes().then((answer) => answer.changes) } : null;

const typing = () => isEditing(document.activeElement as (Element & { type?: string; readOnly?: boolean; disabled?: boolean; isContentEditable?: boolean }) | null);

export function useLiveChanges(source: LiveSource | null, areas: LiveArea | readonly LiveArea[], onChange: () => void) {
  const latest = useRef({ onChange, load: source?.load });
  useEffect(() => { latest.current = { onChange, load: source?.load }; });
  const key = source?.key ?? null, every = source?.every;
  const list = (typeof areas === "string" ? [areas] : [...areas]).sort().join(",");
  useEffect(() => {
    if (key === null || list === "") return;
    const watcher = changeWatcher(key, () => latest.current.load?.() ?? Promise.resolve({}), every);
    let waiting = false;
    // Someone is typing: try again each time focus moves, and run once they are out of every field.
    const retry = () => window.setTimeout(() => {
      if (!waiting || typing()) return;
      waiting = false;
      document.removeEventListener("focusout", retry);
      latest.current.onChange();
    }, 0);
    const changed = () => {
      if (!typing()) { latest.current.onChange(); return; }
      if (waiting) return;
      waiting = true;
      document.addEventListener("focusout", retry);
    };
    const stops = list.split(",").map((area) => watcher.subscribe(area as LiveArea, changed));
    return () => {
      waiting = false;
      document.removeEventListener("focusout", retry);
      for (const stop of stops) stop();
    };
  }, [key, list, every]);
}
