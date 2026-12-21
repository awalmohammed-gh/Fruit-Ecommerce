/**
 * useLiveBadges(key, load, scope): a sidebar's badge counts, kept current without a live connection. Module: hooks; used
 * by the admin (pages/admin/lib/AdminStats.tsx), seller (pages/seller/SellerLayout.tsx) and rider
 * (pages/delivery/DeliveryLayout.tsx) layouts. The counts are asked for again:
 * - every minute while the tab is visible (nothing while it is hidden; at once when it comes back after a minute);
 * - as soon as the bell receives new notices (NEW_NOTICES_EVENT), since most new work arrives with one;
 * - after moving to another page, where the person has usually just done some of the work.
 * Each is one small request of counts. The key scopes the answer to the account (useResource), so one account's counts
 * never show for another. A null key asks nothing and returns null.
 */
import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useResource } from "./useResource";
import { useVisiblePolling } from "./useVisiblePolling";
import { NEW_NOTICES_EVENT } from "../utils/navBadges";

const EVERY = 60_000;

export function useLiveBadges<T>(key: string | null, load: () => Promise<T>, scope: string | null) {
  const counts = useResource(key, load, scope);
  const { reload } = counts;
  const { pathname } = useLocation();
  useVisiblePolling(reload, EVERY, key !== null);
  useEffect(() => {
    if (key === null) return;
    window.addEventListener(NEW_NOTICES_EVENT, reload);
    return () => window.removeEventListener(NEW_NOTICES_EVENT, reload);
  }, [key, reload]);
  // Not on the first page: useResource has just asked.
  const shown = useRef(pathname);
  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    if (key !== null) reload();
  }, [pathname, key, reload]);
  return { counts: counts.data, reload };
}
