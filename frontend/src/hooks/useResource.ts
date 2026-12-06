import { useCallback, useEffect, useState } from "react";
import { RECONNECTED_EVENT } from "../pwa/connection";
import { errorMessage } from "../components/toast/toast";
import { ApiError } from "../frontApisRoute/client";

const message = (error: unknown) => (errorMessage(error, "Something went wrong"));

/**
 * Loads data for a screen. Pass a null key until the data is needed.
 * The key must change whenever the request changes (filters, page, IDs).
 * While a new request runs the previous data stays available, so tables keep their frame instead of flashing.
 */
export function useResource<T>(key: string | null, load: () => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const requestKey = key === null ? null : `${key}#${attempt}`;
  const [result, setResult] = useState<{ key: string; data: T | null; error: string | null; status?: number }>({ key: "", data: null, error: null });

  useEffect(() => {
    if (requestKey === null || requestKey === result.key) return;
    let active = true;
    load().then(
      (data) => { if (active) setResult({ key: requestKey, data, error: null }); },
      (error: unknown) => { if (active) setResult((previous) => ({ key: requestKey, data: previous.data, error: message(error), status: error instanceof ApiError ? error.status : undefined })); },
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
  return { data: result.data, error: settled ? result.error : null, errorStatus: settled ? result.status : undefined, loading: requestKey !== null && !settled, reload, update };
}
