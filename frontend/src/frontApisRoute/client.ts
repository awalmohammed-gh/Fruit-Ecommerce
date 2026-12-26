/**
 * The API client every service in frontApisRoute uses (apiRequest, uploadRequest, ApiError). Module: frontApisRoute.
 *
 * - Sends the HTTP-only sign-in cookies (credentials: include) and the X-GreenFarm-Request header the backend requires
 *   as CSRF protection. No token or account detail is ever stored by the frontend.
 * - Shares overlapping identical reads only; settled answers are never cached, and the shared reads are cleared when an
 *   account signs in or out in any tab, so one account's answer is never handed to another.
 * - A 401 names the sign-in it is about; only that one ends (session.ts).
 * - Says whether the person is using the page (X-GreenFarm-Active, activity.ts), for the admin's idle sign-out.
 * - When the server wants an administrator's password first (428 password-needed), the box on screen asks for it and the
 *   same request is sent again. The server refused it before doing anything, so nothing can happen twice.
 * - Error messages are the server's plain-language ones, or fallbackMessage; status numbers are never shown.
 */
import { endLocalSession, SESSION_CHANGED_EVENT, SESSION_ENDED_EVENT, type Account } from "./session";
import { apiBaseUrl, reportNetworkFailure, reportNetworkSuccess, unreachableMessage } from "../pwa/connection";
import { activityHeader } from "./activity";
import { takeEarlyRead } from "./earlyRead";

export class ApiError extends Error {
  status: number;
  /** A machine-readable cause the server sent with some errors, e.g. why a reset link can't be used. */
  reason?: string;
  /** The stock now, when the server refused a save because it changed meanwhile (409 stock_changed). */
  currentStock?: number;
  constructor(message: string, status: number, reason?: string) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}
const baseUrl = apiBaseUrl;
const accounts: Account[] = ["customer", "admin", "partner"];
const reads = new Map<string, Promise<unknown>>();
const clearReads = () => reads.clear();
if (typeof window !== "undefined") {
  window.addEventListener(SESSION_CHANGED_EVENT, clearReads);
  window.addEventListener(SESSION_ENDED_EVENT, clearReads);
}

// The password box of the admin pages (components/admin/PasswordPrompt.tsx), while one is on screen.
let askPassword: (() => Promise<boolean>) | undefined;
let asking: Promise<boolean> | undefined;
/** `ask` shows the box and says whether the password was right. Returns a function that takes the box away again. */
export function answerPasswordNeeded(ask: () => Promise<boolean>) {
  askPassword = ask;
  return () => { if (askPassword === ask) askPassword = undefined; };
}
/** Requests refused at the same moment share one box. */
function passwordConfirmed() {
  asking ??= askPassword?.().finally(() => { asking = undefined; });
  return asking ?? Promise.resolve(false);
}

/** Share overlapping reads only. Settled results and failures never become a transport cache. */
export function apiRequest<T>(path: string, options: RequestInit = {}, readKey?: string): Promise<T> {
  const method = options.method?.toUpperCase() ?? "GET";
  const key = readKey === undefined
    ? method === "GET" && Object.keys(options).every((option) => option === "method") ? path : undefined
    : JSON.stringify([method, path, readKey]);
  if (key === undefined) {
    if (method !== "GET" && method !== "HEAD") {
      clearReads();
      return send<T>(path, options).finally(clearReads);
    }
    return send<T>(path, options);
  }
  const pending = reads.get(key) as Promise<T> | undefined;
  if (pending) return pending;
  const request = send<T>(path, options).finally(() => {
    if (reads.get(key) === request) reads.delete(key);
  });
  reads.set(key, request);
  return request;
}

async function send<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  let response: Response;
  try {
    // Asked for by the route hints script before the app had loaded (earlyRead.ts); asked again here if it failed.
    response = await takeEarlyRead(path, options) ?? await fetch(`${baseUrl}${path}`, {
      ...options,
      // Send the HTTP-only sign-in cookies, also when VITE_API_URL points at another origin.
      credentials: "include",
      headers: {
        // Let the browser set the multipart boundary for file uploads.
        ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        // Proves the request came from the storefront itself (CSRF protection, see the backend's app.ts).
        "X-GreenFarm-Request": "true",
        // Whether the person is using the page; only then does the request keep an admin signed in (activity.ts).
        ...activityHeader(),
        ...options.headers,
      },
    });
  } catch {
    // No answer at all: offline, or the server is down. The connection notice takes it from here.
    reportNetworkFailure();
    throw new ApiError(unreachableMessage(), 0);
  }
  reportNetworkSuccess();
  // Not JSON: an error page from the hosting in front of the API, for example. Never shown as it is.
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    // The server names which sign-in a 401 is about (and has already cleared its cookie); end only that one.
    if (response.status === 401 && accounts.includes(data.account)) endLocalSession(data.account);
    if (data.code === "password-needed" && await passwordConfirmed()) return send<T>(path, options);
    const message = typeof data.message === "string" && data.message.trim() ? data.message : fallbackMessage(response.status);
    const failure = new ApiError(message, response.status, typeof data.reason === "string" ? data.reason : undefined);
    if (data.code === "stock_changed" && typeof data.stock === "number") failure.currentStock = data.stock;
    throw failure;
  }
  return data as T;
}

/** What people read when the server sent no message of its own. Status numbers are never shown. */
export function fallbackMessage(status: number) {
  if (status === 400 || status === 422) return "Some of the details aren't valid. Please check them and try again.";
  if (status === 401) return "Please sign in to continue.";
  if (status === 403) return "You don't have permission to do that.";
  if (status === 404) return "We couldn't find what you were looking for.";
  if (status === 408 || status === 504) return "This is taking longer than usual. Please try again.";
  if (status === 409) return "This changed while you were working. Please refresh the page and try again.";
  if (status === 413) return "That is too large to send. Please make it smaller and try again.";
  if (status === 429) return "Too many attempts. Please wait a moment and try again.";
  return "Something went wrong on our side. Please try again in a moment.";
}

/**
 * Sends a file upload and reports its progress (seller onboarding redesign: document, logo and cover uploads show a
 * progress bar). fetch can't report upload progress, so this uses XMLHttpRequest with the same rules as send():
 * cookies included, the X-GreenFarm-Request header, the server's message (or a friendly fallback) on failure, and the
 * same handling of an ended session.
 * Every upload uses it, so every upload form can show progress and then the server's checks (100% sent means
 * the server is now checking the file; it is accepted only when the server answers).
 * @param onProgress called with 0–100 while the file is sent.
 * @param options another method (the profile photo is a PATCH) and extra headers.
 */
export function uploadRequest<T>(path: string, body: FormData, onProgress?: (percent: number) => void,
  options: { method?: "POST" | "PATCH"; headers?: Record<string, string> } = {}): Promise<T> {
  reads.clear();
  return new Promise<T>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(options.method ?? "POST", `${baseUrl}${path}`);
    request.withCredentials = true;
    request.setRequestHeader("X-GreenFarm-Request", "true");
    for (const [name, value] of Object.entries({ ...activityHeader(), ...options.headers })) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => { if (event.lengthComputable && onProgress) onProgress(Math.round((event.loaded / event.total) * 100)); };
    request.onerror = () => { reportNetworkFailure(); reject(new ApiError(unreachableMessage(), 0)); };
    request.onload = () => {
      reportNetworkSuccess();
      let data: Record<string, unknown> = {};
      try { data = JSON.parse(request.responseText || "{}"); } catch { /* not JSON: use the fallback message */ }
      if (request.status >= 200 && request.status < 300) return resolve(data as T);
      if (request.status === 401 && accounts.includes(data.account as Account)) endLocalSession(data.account as Account);
      const message = typeof data.message === "string" && data.message.trim() ? data.message : fallbackMessage(request.status);
      reject(new ApiError(message, request.status, typeof data.reason === "string" ? data.reason : undefined));
    };
    request.send(body);
  }).finally(clearReads);
}
