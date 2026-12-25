/**
 * Whether the person is using the page right now, for the admin's idle sign-out (security audit GF-04). Module: frontApisRoute.
 *
 * The server signs an administrator out after an hour without use (backend/middleware/auth.ts ADMIN_IDLE_MS). The
 * dashboard refreshes itself every few seconds, so a request alone doesn't show anybody is there: requests sent within a
 * minute of a click, key, scroll, touch or mouse movement, of coming back to the tab, or of opening the page carry
 * X-GreenFarm-Active (client.ts), and only those count. Nothing is stored; only the time of the last use, in memory.
 */
export const ACTIVE_FOR_MS = 60_000;

/** A clock of the person's last use; `now` is replaceable for tests. Opening the page counts as use. */
export function activityClock(now: () => number = Date.now) {
  let last = now();
  return {
    used: () => { last = now(); },
    recent: () => now() - last < ACTIVE_FOR_MS,
  };
}

const clock = activityClock();
if (typeof window !== "undefined") {
  for (const event of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"])
    window.addEventListener(event, clock.used, { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") clock.used(); });
}

/** The header for a request: present only while the person has used the page in the last minute. */
export const activityHeader = (): Record<string, string> => (clock.recent() ? { "X-GreenFarm-Active": "true" } : {});
