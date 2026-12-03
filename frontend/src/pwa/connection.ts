import { useSyncExternalStore } from "react";

/**
 * Whether the app can reach the store's server.
 *
 * The browser's online/offline events are only hints (a Wi-Fi with no internet still counts as "online"), so a
 * failed request or an "online" event is confirmed by asking the server's health check. The answer is one of:
 *   - "online":      requests are getting through.
 *   - "offline":     the device has no connection.
 *   - "unreachable": the device is online, but the server can't be reached right now.
 * While not online, the health check is retried in the background (less often each time) whenever the page is
 * visible, and straight away when the device says it is back online. When the server answers again,
 * RECONNECTED_EVENT is sent so screens that failed to load fetch their data again, without a page reload.
 */
export type Connection = "online" | "offline" | "unreachable";

export const RECONNECTED_EVENT = "greenfarm:reconnected";
export const OFFLINE_MESSAGE = "You're currently offline. Please check your internet connection and try again.";
export const UNREACHABLE_MESSAGE = "We can't reach the store right now. Please try again in a moment.";
/** The API's address: the same one the request client uses. */
export const apiBaseUrl = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");

const browser = typeof window !== "undefined";
const deviceOffline = () => browser && navigator.onLine === false;

let state: Connection = deviceOffline() ? "offline" : "online";
const listeners = new Set<() => void>();
let checking: Promise<boolean> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryDelay = 0;
const RETRY_STEPS_MS = [4000, 8000, 15000, 30000];

function set(next: Connection) {
  if (next === state) return;
  const recovered = next === "online";
  state = next;
  listeners.forEach((listener) => listener());
  if (recovered) {
    clearTimeout(retryTimer);
    retryDelay = 0;
    window.dispatchEvent(new Event(RECONNECTED_EVENT));
  }
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  if (state === "online" || document.visibilityState !== "visible") return;
  const wait = RETRY_STEPS_MS[Math.min(retryDelay, RETRY_STEPS_MS.length - 1)];
  retryDelay += 1;
  retryTimer = setTimeout(() => { void checkConnection(); }, wait);
}

/** Asks the server whether it can be reached. Calls made while one check is running share it. */
export function checkConnection(): Promise<boolean> {
  if (!browser) return Promise.resolve(true);
  if (deviceOffline()) {
    set("offline");
    scheduleRetry();
    return Promise.resolve(false);
  }
  checking ??= fetch(`${apiBaseUrl}/health`, { cache: "no-store", credentials: "omit" })
    .then((response) => response.ok)
    .catch(() => false)
    .then((reachable) => {
      if (reachable) set("online");
      else { set(deviceOffline() ? "offline" : "unreachable"); scheduleRetry(); }
      return reachable;
    })
    .finally(() => { checking = null; });
  return checking;
}

/** A request failed before any answer arrived (see frontApisRoute/client.ts). */
export function reportNetworkFailure() {
  if (checking) return;
  void checkConnection();
}
/** A request got an answer from the server, so it can be reached. */
export function reportNetworkSuccess() {
  if (state !== "online") set("online");
}

/** The message for a request that couldn't reach the server. */
export const unreachableMessage = () => (deviceOffline() ? OFFLINE_MESSAGE : "Unable to reach the server. Please try again.");

if (browser) {
  window.addEventListener("offline", () => { set("offline"); scheduleRetry(); });
  window.addEventListener("online", () => { retryDelay = 0; void checkConnection(); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state !== "online") { retryDelay = 0; void checkConnection(); }
  });
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => state;
export const getConnection = snapshot;
/** The current connection, updated as it changes. */
export const useConnection = () => useSyncExternalStore(subscribe, snapshot, () => "online" as Connection);
