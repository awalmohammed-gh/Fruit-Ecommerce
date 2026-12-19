/**
 * ScrollMemory: restores where each page was left when moving back and forward during a visit, and opens new pages at
 * the top (or at their #section). Module: components/common; rendered once in App.
 * Positions are kept in memory only, by address with its query: nothing is stored on the device, and a reload starts
 * afresh. See the JSDoc below for how it waits for content to load before restoring.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

/**
 * Where each page was left during this visit, by address (with its query, so two searches are separate).
 * Kept in memory only: nothing is stored on the device, and a reload starts afresh.
 */
const positions = new Map<string, number>();
const MAX_REMEMBERED = 100;
// A page whose content never grows tall enough (fewer products than before, say) stops waiting after this.
const GIVE_UP_AFTER_MS = 4000;
// Content above the spot can still be arriving after the page is tall enough (product cards, banners), which
// would push the spot down. The spot is held until the page has stopped changing size for this long.
const SETTLED_AFTER_MS = 800;
// The visitor taking over: scrolling, touching, clicking or using the keyboard ends any waiting.
const TAKE_OVER = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

const remember = (key: string, y: number) => {
  positions.delete(key); // most recent last, so the oldest is the one dropped
  positions.set(key, y);
  if (positions.size > MAX_REMEMBERED) positions.delete(positions.keys().next().value!);
};
const scrollToY = (top: number) => window.scrollTo({ top, left: 0, behavior: "instant" });
const lowest = () => Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
const section = (hash: string) => {
  try { return hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null; } catch { return null; }
};

/**
 * Scroll position when moving between pages, by link or by the back and forward buttons:
 *   - a page not opened yet in this visit opens at the top (or at its #section, when the link names one, also when
 *     the address is opened directly: a new tab, a link from an email);
 *   - a page opened before opens where it was left, once its content has loaded far enough to get there.
 * Only a change of page counts: a new filter, sort or page of results (the query) or a #section on the same page
 * is left to that page, as before.
 */
export default function ScrollMemory() {
  const { pathname, search, hash } = useLocation();
  const key = pathname + search;
  const current = useRef(key);
  // The first page is handled too when its address names a #section: the browser's own jump happens before the
  // content exists. Otherwise the first page is left where the browser put it.
  const shownPath = useRef<string | null>(hash ? null : pathname);
  const restoring = useRef(false);

  // The browser's own restoring only knows full page loads, and would fight this one on back and forward.
  useEffect(() => {
    if (!("scrollRestoration" in history)) return;
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => { history.scrollRestoration = previous; };
  }, []);

  // Note where the page on screen is scrolled to, as it happens (not while this component is moving it).
  useEffect(() => {
    const note = () => { if (!restoring.current) remember(current.current, window.scrollY); };
    window.addEventListener("scroll", note, { passive: true });
    return () => window.removeEventListener("scroll", note);
  }, []);

  // Before the new page paints, so it never shows at the old page's height (that was the footer).
  useLayoutEffect(() => {
    current.current = key;
    if (shownPath.current === pathname) return;
    shownPath.current = pathname;

    const saved = positions.get(key);
    if (saved === undefined && !hash) { scrollToY(0); return; }

    // Wait for the content (data loads after the page's code) to be tall enough, starting from the top.
    restoring.current = true;
    scrollToY(0);
    let finished = false;
    let settled = 0;
    const end = (keep: boolean) => {
      if (finished) return;
      finished = true;
      restoring.current = false;
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(settled);
      TAKE_OVER.forEach((name) => window.removeEventListener(name, takeOver));
      if (keep) remember(key, window.scrollY);
    };
    // Runs now and whenever the page changes size: go to the spot once it can be reached, and again after
    // every later change, until the page has settled.
    const attempt = () => {
      if (saved === undefined) {
        const target = section(hash);
        if (!target) return;
        target.scrollIntoView({ block: "start", behavior: "instant" });
      } else if (saved <= lowest() + 1) {
        scrollToY(saved);
      } else {
        return;
      }
      clearTimeout(settled);
      settled = window.setTimeout(() => end(true), SETTLED_AFTER_MS);
    };
    const takeOver = () => end(true);
    const observer = new ResizeObserver(attempt);
    observer.observe(document.documentElement);
    observer.observe(document.body);
    const timer = window.setTimeout(() => {
      if (saved !== undefined) scrollToY(Math.min(saved, lowest()));
      end(true);
    }, GIVE_UP_AFTER_MS);
    TAKE_OVER.forEach((name) => window.addEventListener(name, takeOver, { passive: true }));
    attempt();
    return () => end(false);
  }, [key, pathname, hash]);

  return null;
}
