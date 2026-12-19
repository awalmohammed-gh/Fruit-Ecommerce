/**
 * Frontend data isolation for useResource (Phase 15). Module: utils; used by hooks/useResource.ts and tested
 * in tests/resource-scope.test.ts (kept free of React so the rule runs in plain Node tests).
 *
 * useResource keeps the previous answer on screen while a new request runs, so a table keeps its frame when
 * the page or a filter changes. That is wrong when the request is for a different owner: another account,
 * another seller, or another record (going back from /admin/vendors/B to /admin/vendors/A, or the next
 * listing in a review queue). A "scope" names that owner. Data is only shown while it belongs to the current
 * scope, and a failed load for a new owner shows the error state rather than the previous owner's data.
 * So one owner's answer can never be shown, or acted on, under another's name.
 *
 * This only decides what the screen shows. The backend authorizes every request again; a scope never grants
 * access to anything.
 */

/** No scope given: the resource keeps its previous data across key changes, as before Phase 15. */
export const UNSCOPED: unique symbol = Symbol("unscoped");
export type ResourceScope = string | null | typeof UNSCOPED;

/**
 * The data a screen may show. `stored` is the scope the data was loaded under, `current` the scope now.
 * Unscoped resources always show their data; scoped ones only when both scopes match. A null scope
 * (nobody signed in, no record chosen) never matches loaded data, so signing out hides it at once.
 */
export function scopedData<T>(data: T | null, stored: ResourceScope, current: ResourceScope): T | null {
  if (current === UNSCOPED) return data;
  return current !== null && stored === current ? data : null;
}

