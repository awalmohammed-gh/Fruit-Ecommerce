/**
 * Early reads: an API answer the route hints script (vite.config.ts routeHints, src/utils/routeHints.ts) asked for
 * while the app's main script was still downloading, handed to the first request for the same address.
 * The product page, for example, otherwise asks for its product only once its own code has arrived and run.
 * The answer is used once, only for a plain GET of exactly that path within EARLY_READ_MS, and only when the API is
 * on the site itself (the script always asks /api). Anything else asks the server as usual, so a wrong guess costs
 * one unused request and never shows the wrong data.
 */
import { apiBaseUrl } from "../pwa/connection";

/** How long an early answer stays usable: the page asks for it within a few seconds of opening. */
export const EARLY_READ_MS = 15_000;

/** What the route hints script leaves on window: the API path (without /api), when it asked, and the answer. */
export interface EarlyRead { path: string; at: number; response: Promise<Response | null> }

declare global {
  interface Window { __greenfarmEarlyRead?: EarlyRead }
}

/**
 * The early answer for `path`, taken off the window so it is used once; null when there is none for this request.
 * `options` must hold nothing but the method (GET), as the early request had no body or extra headers.
 */
export function takeEarlyRead(path: string, options: RequestInit): Promise<Response | null> | null {
  if (typeof window === "undefined") return null;
  const early = window.__greenfarmEarlyRead;
  if (!early || early.path !== path || apiBaseUrl !== "/api") return null;
  if ((options.method ?? "GET").toUpperCase() !== "GET" || Object.keys(options).some((option) => option !== "method")) return null;
  delete window.__greenfarmEarlyRead;
  return Date.now() - early.at <= EARLY_READ_MS ? early.response : null;
}
