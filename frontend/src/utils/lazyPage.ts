import { lazy, type ComponentType } from "react";
import { restartForNewRelease } from "./pageReload";

/**
 * A route component whose code is downloaded the first time it's needed, so a shopper opening the home page
 * never downloads the admin dashboard, the delivery partner area or the map library.
 * `preload()` starts that download early (e.g. while the browser is idle) so the first visit feels instant.
 * When a page the visitor opened can't be downloaded, utils/pageReload.ts decides what happens; an early download that
 * fails is only tried again later.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  let pending: Promise<{ default: T }> | undefined;
  const preload = () => (pending ??= load().catch((error: unknown) => { pending = undefined; throw error; }));
  return Object.assign(lazy(() => preload().catch(restartForNewRelease)), { preload });
}

// Background tasks wait in one queue and run one per quiet moment, never while the shopper is scrolling:
// work that lands mid-scroll (parsing a prefetched page, rendering a shelf) is what makes scrolling stutter.
const queue: Array<() => void> = [];
const SCROLL_QUIET_MS = 400;
let lastScroll = -Infinity;
let state: "new" | "waiting" | "ready" | "running" = "new";

const onIdle = (callback: () => void) => {
  if ("requestIdleCallback" in window) window.requestIdleCallback(callback, { timeout: 3000 });
  else setTimeout(callback, 50);
};

function runNext() {
  const task = queue.shift();
  if (!task) { state = "ready"; return; }
  state = "running";
  const attempt = () => {
    if (performance.now() - lastScroll < SCROLL_QUIET_MS) { setTimeout(attempt, SCROLL_QUIET_MS); return; }
    try { task(); } finally { onIdle(runNext); }
  };
  onIdle(attempt);
}

/**
 * Runs `task` a little after the page has loaded, when the browser has a quiet moment and the shopper isn't
 * scrolling. The load event comes before the hero picture and the content pictures (they start once the
 * content has arrived), so the extra wait keeps this background work from taking bandwidth they need on a
 * slow connection. Tasks run one at a time, in the order they were queued.
 */
export function whenIdle(task: () => void, afterLoadMs = 4000) {
  queue.push(task);
  if (state === "ready") { runNext(); return; }
  if (state !== "new") return;
  state = "waiting";
  window.addEventListener("scroll", () => { lastScroll = performance.now(); }, { passive: true, capture: true });
  const start = () => setTimeout(runNext, afterLoadMs);
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}
