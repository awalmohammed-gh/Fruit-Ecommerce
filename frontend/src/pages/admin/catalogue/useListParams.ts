/**
 * useListParams: the filters and page of a Catalogue list, kept in the address so a view can be shared and the back
 * button works. Module: pages/admin/catalogue.
 * set(key, value) changes one (an empty value removes it) and goes back to page 1, except for the page itself and an open
 * window ("review"), which are also steps the back button undoes. only(keys, key, value) switches between filters that go
 * one at a time. useRealPage moves to the last page there is when the one in the address no longer exists, so deleting the
 * last row never leaves an empty page; it takes the wrong page's place in the history, so Back doesn't return to it.
 */
import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { lastRealPage } from "../lib/catalogue";

const STEPS = ["page", "review"];

export function useListParams() {
  const [params, setParams] = useSearchParams();
  const get = (key: string) => params.get(key) ?? "";
  const set = (key: string, value: string) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (value) next.set(key, value); else next.delete(key);
    if (!STEPS.includes(key)) next.delete("page");
    return next;
  }, { replace: !STEPS.includes(key) });
  /** Of these filters only `key` stays on (none without it), from page 1; anything else in the address stays. */
  const only = (keys: string[], key?: string, value = "") => setParams((current) => {
    const next = new URLSearchParams([...current].filter(([name]) => name !== "page" && !keys.includes(name)));
    if (key && value) next.set(key, value);
    return next;
  }, { replace: true });
  const clear = (...keys: string[]) => only(keys);
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  return { get, set, only, clear, page };
}

export function useRealPage(pagination: { page: number; totalPages: number } | undefined, only: (keys: string[], key?: string, value?: string) => void) {
  const last = lastRealPage(pagination);
  useEffect(() => {
    if (last !== null) only(["page"], "page", last > 1 ? String(last) : "");
    // `only` is new on every render; only a page past the end matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last]);
}
