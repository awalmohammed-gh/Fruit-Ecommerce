/**
 * What happens when a page's code can't be downloaded. Module: utils; used by utils/lazyPage.ts.
 *
 * Each page is its own file, and a new release gives the files new names. A tab left open since the release before asks
 * for a file that is gone, so the site starts again, once, at the address the visitor chose, and gets the new names.
 * If that doesn't help, or there is no connection, the error goes on to components/common/PageBoundary.tsx, which shows
 * a message with a Try again button.
 * Browser storage: only the time of that restart, for this visit, so it can never go round in circles.
 */
const TRIED_KEY = "greenfarm.page-restarted";
const AGAIN_AFTER_MS = 60_000;

/** Whether to start the site again now: only with a connection, and not when it was just tried. */
export const mayReload = (triedAt: string | null, now: number, online: boolean) =>
  online && (triedAt === null || now - Number(triedAt) > AGAIN_AFTER_MS);

/** Starts the site again when that may help (the page on screen stays until then); otherwise passes the error on. */
export function restartForNewRelease(error: unknown): Promise<never> {
  try {
    const now = Date.now();
    if (mayReload(sessionStorage.getItem(TRIED_KEY), now, navigator.onLine)) {
      sessionStorage.setItem(TRIED_KEY, String(now));
      window.location.reload();
      return new Promise<never>(() => {});
    }
  } catch { /* No storage: we can't tell whether it was just tried, so we don't. */ }
  return Promise.reject(error);
}
