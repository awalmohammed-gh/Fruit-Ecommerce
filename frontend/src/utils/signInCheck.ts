/**
 * When a page asks the server who is signed in and the answer fails: ask again, or give up. Module: utils. No requests.
 * Used by context/AdminAuthContext.tsx, so a refresh on a busy or slow server doesn't look like a sign-out.
 */
// The waits before asking again, one per try.
export const RETRY_AFTER_MS = [1_500, 3_000, 6_000, 12_000];

/**
 * How long to wait before asking again, or null to stop. `status` is the failed answer's HTTP status (0: no connection,
 * -1: not an HTTP answer at all) and `tries` how many times the page has already asked again.
 * 401 is the server saying "signed out", and no connection is handled when the connection comes back, so neither is
 * asked again here.
 */
export function retryWait(status: number, tries: number): number | null {
  if (status === 401 || status === 0) return null;
  return RETRY_AFTER_MS[tries] ?? null;
}
