/**
 * useResource: the one data-loading hook of the app. Module: hooks; used by nearly every screen (storefront,
 * customer account, seller workspace, platform administration and the delivery portal).
 *
 * It runs one request per key, ignores late answers for a key that is no longer current, keeps the previous
 * data while a new request runs (so tables keep their frame), retries by itself once the connection is back,
 * and offers reload() and update() for screens that save changes.
 *
 * Data isolation (Phase 15): pass `scope`, the owner of the data (an account ID, a seller slug or a record
 * ID), whenever the key can change to a different owner while the screen stays mounted. Data loaded for one
 * scope is never returned under another; see utils/resourceScope.ts. Leave it out for public data and for
 * screens whose key only changes page or filters for the same owner.
 */
import { useCallback, useEffect, useState } from "react";
import { RECONNECTED_EVENT } from "../pwa/connection";
import { errorMessage } from "../components/toast/toast";
import { ApiError } from "../frontApisRoute/client";
import { scopedData, UNSCOPED, type ResourceScope } from "../utils/resourceScope";

const message = (error: unknown) => (errorMessage(error, "Something went wrong"));

interface Result<T> { key: string; scope: ResourceScope; data: T | null; error: string | null; status?: number }

/**
 * Loads data for a screen. Pass a null key until the data is needed.
 * The key must change whenever the request changes (filters, page, IDs).
 * While a new request runs the previous data stays available, so tables keep their frame instead of flashing,
 * unless `scope` changed: then the screen shows its loading state instead of another owner's data.
 *
 * @param key   Describes everything `load` reads; null means "not needed yet".
 * @param load  Makes the request.
 * @param scope Optional owner of the data (null: nobody, so nothing is shown). Omit for unscoped data.
 */
export function useResource<T>(key: string | null, load: () => Promise<T>, scope: ResourceScope = UNSCOPED) {
  const [attempt, setAttempt] = useState(0);
  const requestKey = key === null ? null : `${key}#${attempt}`;
  const [result, setResult] = useState<Result<T>>({ key: "", scope: UNSCOPED, data: null, error: null });

  useEffect(() => {
    if (requestKey === null || requestKey === result.key) return;
    let active = true;
    // The scope belongs in the key, so the scope at request time is the scope of the answer.
    const requestScope = scope;
    load().then(
      (data) => { if (active) setResult({ key: requestKey, scope: requestScope, data, error: null }); },
      (error: unknown) => {
        if (!active) return;
        setResult((previous) => ({
          key: requestKey,
          scope: requestScope,
          // A failure keeps the previous data only while it is still this scope's, so the screen can show it
          // beside the error; for a new owner the error state shows on its own.
          data: scopedData(previous.data, previous.scope, requestScope),
          error: message(error),
          status: error instanceof ApiError ? error.status : undefined,
        }));
      },
    );
    return () => { active = false; };
    // `key` describes everything `load` reads, so it is the dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  // Applies a local change after a successful save without refetching.
  const update = useCallback((change: (data: T) => T) => {
    setResult((previous) => (previous.data === null ? previous : { ...previous, data: change(previous.data) }));
  }, []);

  const settled = result.key === requestKey;
  const failed = settled && result.error !== null;
  // A screen that couldn't load (offline, or the server was down) loads again by itself once the connection is back.
  useEffect(() => {
    if (!failed) return;
    window.addEventListener(RECONNECTED_EVENT, reload);
    return () => window.removeEventListener(RECONNECTED_EVENT, reload);
  }, [failed, reload]);

  // errorStatus: the HTTP status of a failed request, for decisions such as "not found". Never shown to people.
  return {
    data: scopedData(result.data, result.scope, scope),
    error: settled ? result.error : null,
    errorStatus: settled ? result.status : undefined,
    loading: requestKey !== null && !settled,
    reload,
    update,
  };
}
