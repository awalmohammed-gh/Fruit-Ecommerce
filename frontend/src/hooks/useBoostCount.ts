/**
 * useBoostCount: counts one sponsored card or row as seen (half of it on the screen for a second, hooks/useSeen.ts) and
 * as opened (one of its links followed). Module: hooks; used by components/common/CountedBoost.tsx and
 * landing/ProductShelf.tsx. The rules are in utils/boostCounts.ts.
 * Nothing about the shopper is sent: no cookies, no sign-in, only which product or store and where.
 */
import type { MouseEvent, RefObject } from "react";
import { apiBaseUrl } from "../pwa/connection";
import { boostCounter, type BoostItem, type BoostShown } from "../utils/boostCounts";
import { useSeen } from "./useSeen";

const WAIT_MS = 2000;
const { count, flush } = boostCounter((items: BoostItem[]) => {
  void fetch(`${apiBaseUrl}/home/shown`, {
    // keepalive: following a link or closing the tab may end the page before this has gone.
    method: "POST", keepalive: true, credentials: "omit", headers: { "Content-Type": "application/json", "X-GreenFarm-Request": "true" }, body: JSON.stringify({ items }),
  }).catch(() => undefined);
}, (run) => window.setTimeout(run, WAIT_MS));
// Leaving the page, or putting the phone away: what is waiting goes now.
document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });

export interface CountedAs {
  /** The object loaded for this page view: it is counted once. */
  visit: object;
  shown: BoostShown;
  /** Only links to this address are openings (a product's own page, not its seller's); without it, every link is. */
  to?: string;
}

/** @param boost null: not a paid place, so nothing is counted. @returns what to put on the element. */
export function useBoostCount(element: RefObject<Element | null>, boost: CountedAs | null) {
  useSeen(element, boost !== null, () => { if (boost) count(boost.visit, boost.shown, "seen"); });
  if (!boost) return {};
  const opened = (event: MouseEvent) => {
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    if (link && (!boost.to || link.getAttribute("href") === boost.to)) count(boost.visit, boost.shown, "opened");
  };
  // The mouse wheel's button opens a link in a new tab.
  return { onClick: opened, onAuxClick: (event: MouseEvent) => { if (event.button === 1) opened(event); } };
}
