import { useSyncExternalStore } from "react";

/**
 * Installing the store as an app. Browsers differ, so each gets its own way:
 *   - "prompt":     Chrome, Edge, Samsung Internet and others that offer an install prompt the page can open.
 *                   The browser's event is kept and its prompt opens only when the visitor presses Install app.
 *   - "ios":        iPhone and iPad (every browser there): Share, then Add to Home Screen. No prompt exists.
 *   - "mac-safari": Safari 17 or later on a Mac: File, then Add to Dock. No prompt exists.
 *   - "menu":       Android browsers, and Chrome, Edge and Opera on a computer, before (or without) their prompt:
 *                   the browser's menu or address bar has Install / Add to Home screen.
 *   - "unsupported": browsers that can't install sites as apps (e.g. Firefox or older Safari on a computer).
 *   - null:         already running as the installed app (or not in a browser).
 * The automatic offer (AppNotices) appears only for "prompt", "ios" and "mac-safari"; the footer's Install
 * GreenFarm button explains every way, so nobody is left without instructions.
 * Installation is only reported as done when the browser confirms it (the appinstalled event).
 */
export type InstallWay = "prompt" | "ios" | "mac-safari" | "menu" | "unsupported" | null;
/** Ways worth offering unprompted: one tap, or steps that always work on that device. */
export const offeredWay = (way: InstallWay) => way === "prompt" || way === "ios" || way === "mac-safari";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** How a browser without an install prompt can still install, from its user agent. */
export function manualInstallWay(userAgent: string, maxTouchPoints: number): Exclude<InstallWay, "prompt" | null> {
  // iPadOS asks for desktop sites by default, so an iPad reports itself as a Mac with a touch screen.
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return "ios";
  const safari = /Macintosh/.test(userAgent) && /Version\/(\d+)[\d.]* Safari\//.exec(userAgent);
  if (safari && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(userAgent) && Number(safari[1]) >= 17) return "mac-safari";
  // Every main Android browser (Chrome, Samsung Internet, Firefox, Edge, Opera) can add a site from its menu.
  if (/Android/.test(userAgent)) return "menu";
  // Chromium on a computer installs from the address bar or menu, even when it hasn't sent its prompt (yet).
  if (/Chrome\/|Chromium\/|Edg\//.test(userAgent) && !/Firefox/.test(userAgent)) return "menu";
  return "unsupported";
}

const DISMISSED_KEY = "greenfarm.install-prompt.dismissed-at";
export const DISMISS_DAYS = 30;
/** After "Not now", the offer stays hidden for DISMISS_DAYS. */
export function dismissedRecently(stored: string | null, now = Date.now()) {
  const at = Number(stored);
  return Number.isFinite(at) && at > 0 && now - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
}

const browser = typeof window !== "undefined";
let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
let dismissed = false;
const listeners = new Set<() => void>();
const publish = () => listeners.forEach((listener) => listener());

/** Already opened as the installed app (home screen, dock, app list). */
export function runningInstalled() {
  if (!browser) return false;
  const standalone = ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"].some((mode) => window.matchMedia?.(`(display-mode: ${mode})`).matches);
  return standalone || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Starts listening for the browser's install offer. Call once, as early as possible: the offer can come early. */
export function watchInstallOffer() {
  if (!browser) return;
  try { dismissed = dismissedRecently(window.localStorage.getItem(DISMISSED_KEY)); } catch { /* Storage blocked: offer again. */ }
  window.addEventListener("beforeinstallprompt", (event) => {
    // Keep the browser's own banner from interrupting; the app offers it at a calmer moment instead.
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    publish();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    deferred = null;
    publish();
  });
}

function installWay(): InstallWay {
  if (!browser || installed || runningInstalled()) return null;
  if (deferred) return "prompt";
  return manualInstallWay(navigator.userAgent, navigator.maxTouchPoints || 0);
}

/** Opens the browser's own install prompt. Only call it from a click. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const event = deferred;
  if (!event) return "unavailable";
  // A prompt can be shown only once; the browser offers a new one later if the visitor says no.
  deferred = null;
  publish();
  try {
    await event.prompt();
    return (await event.userChoice).outcome;
  } catch {
    return "unavailable";
  }
}

/** "Not now": remember it, so the offer doesn't come back for a while. */
export function dismissInstallOffer() {
  dismissed = true;
  try { window.localStorage.setItem(DISMISSED_KEY, String(Date.now())); } catch { /* Hidden for this visit only. */ }
  publish();
}

interface InstallState { way: InstallWay; dismissed: boolean; installed: boolean }
let cached: InstallState = { way: null, dismissed, installed };
function snapshot(): InstallState {
  const way = installWay();
  if (cached.way !== way || cached.dismissed !== dismissed || cached.installed !== installed) cached = { way, dismissed, installed };
  return cached;
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const serverState: InstallState = { way: null, dismissed: false, installed: false };
export const useInstallState = () => useSyncExternalStore(subscribe, snapshot, () => serverState);
