import { useSyncExternalStore } from "react";
import { NEW_NOTICES_EVENT, PUSH_EVENT } from "../utils/navBadges";
import { pushRemembered } from "./pushMemory";

/**
 * Registers the service worker (public/sw.js, built from pwa/service-worker.js) and tracks new releases.
 *
 * - Production builds on HTTPS (or localhost) only: the dev server never registers one, so hot reload is untouched.
 *   Browsers without service workers, or a failed registration, simply keep using the normal website.
 * - A new release installs in the background and then waits. "update" becomes "available", and nothing changes
 *   until the visitor presses Update now: then the new worker takes over and this tab reloads once.
 * - Other open tabs are never reloaded for the visitor. They show "ready" (Reload to use the new version)
 *   and keep running their current version, whose files stay stored, until the visitor reloads them.
 * - "Later" hides the notice for this visit; the update is offered again next time, and a waiting release also
 *   starts by itself once every tab of the app has been closed, so nobody is stuck on an old version.
 * - Push notifications: when one arrives while the app is open, the worker says so and the app's bell, badges and
 *   live screens check the server at once (PUSH_EVENT, NEW_NOTICES_EVENT). A click on a notification whose page the
 *   worker can't open itself arrives as GREENFARM_OPEN. If push was turned on in this browser before, pwa/push.ts is
 *   loaded after start-up to keep the server in step with the browser (nobody else downloads it).
 */
export type UpdateState = "none" | "available" | "ready";

let update: UpdateState = "none";
let waiting: ServiceWorker | null = null;
let started = false;
let applying = false;
let reloading = false;
const listeners = new Set<() => void>();
const UPDATE_CHECK_EVERY_MS = 30 * 60 * 1000;

function set(next: UpdateState) {
  if (next === update) return;
  update = next;
  listeners.forEach((listener) => listener());
}

function reloadOnce() {
  if (reloading) return;
  reloading = true;
  window.location.reload();
}

export function startServiceWorker() {
  if (started || !import.meta.env.PROD || typeof window === "undefined" || !("serviceWorker" in navigator) || !window.isSecureContext) return;
  started = true;
  const container = navigator.serviceWorker;
  const hadController = !!container.controller;

  container.addEventListener("message", (event: MessageEvent) => {
    const data = event.data as { type?: string; link?: unknown } | null;
    if (data?.type === "GREENFARM_PUSH") {
      window.dispatchEvent(new Event(PUSH_EVENT));
      window.dispatchEvent(new Event(NEW_NOTICES_EVENT));
    } else if (data?.type === "GREENFARM_OPEN" && typeof data.link === "string" && /^\/(?!\/)/.test(data.link)) window.location.assign(data.link);
  });

  container.addEventListener("controllerchange", () => {
    if (applying) reloadOnce();
    // Another tab applied the update. The very first install also takes control, which needs no notice.
    else if (hadController) set("ready");
  });

  const offer = (worker: ServiceWorker) => {
    // Only an update: the first install has no previous version to replace.
    if (!container.controller) return;
    waiting = worker;
    set("available");
  };
  const track = (worker: ServiceWorker) => {
    worker.addEventListener("statechange", () => { if (worker.state === "installed") offer(worker); });
  };

  const register = async () => {
    try {
      const registration = await container.register("/sw.js", { scope: "/", updateViaCache: "none" });
      if (registration.waiting) offer(registration.waiting);
      if (registration.installing) track(registration.installing);
      registration.addEventListener("updatefound", () => { if (registration.installing) track(registration.installing); });
      if (pushRemembered()) void import("./push").then(({ resyncPush }) => resyncPush()).catch(() => { /* tried again next start */ });
      // Look for a new release when the app comes back to the foreground (installed apps stay open for days).
      let lastCheck = Date.now();
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "visible" || Date.now() - lastCheck < UPDATE_CHECK_EVERY_MS) return;
        lastCheck = Date.now();
        registration.update().catch(() => { /* Offline or the server is busy: try again next time. */ });
      });
    } catch {
      // Not allowed or not available (private mode, blocked storage): the website works the same without it.
    }
  };
  // After the page has loaded, so registering never competes with the first visit's own downloads.
  if (document.readyState === "complete") void register();
  else window.addEventListener("load", () => void register(), { once: true });
}

/** Update now: the waiting release takes over and this tab reloads once to load it. */
export function applyUpdate() {
  const worker = waiting;
  if (!worker || worker.state === "redundant" || update === "ready") { reloadOnce(); return; }
  applying = true;
  worker.postMessage({ type: "SKIP_WAITING" });
  // If the switch doesn't happen (the worker failed), a plain reload still loads the newest files from the server.
  setTimeout(reloadOnce, 10_000);
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => update;
export const useUpdateState = () => useSyncExternalStore(subscribe, snapshot, () => "none" as UpdateState);
