import { endLocalSession, SESSION_CHANGED_EVENT, SESSION_ENDED_EVENT, type Account } from "./session";
import { apiBaseUrl, reportNetworkFailure, reportNetworkSuccess, unreachableMessage } from "../pwa/connection";

export class ApiError extends Error {
  status: number;
  /** A machine-readable cause the server sent with some errors, e.g. why a reset link can't be used. */
  reason?: string;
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
    response = await fetch(`${baseUrl}${path}`, {
      ...options,
      // Send the HTTP-only sign-in cookies, also when VITE_API_URL points at another origin.
      credentials: "include",
      headers: {
        // Let the browser set the multipart boundary for file uploads.
        ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        // Proves the request came from the storefront itself (CSRF protection, see the backend's app.ts).
        "X-GreenFarm-Request": "true",
        ...options.headers,
      },
    });
  } catch {
    // No answer at all: offline, or the server is down. The connection notice takes it from here.
    reportNetworkFailure();
    throw new ApiError(unreachableMessage(), 0);
  }
  reportNetworkSuccess();
  const data = await response
    .json()
    .catch(() => ({ message: "The server returned an invalid response" }));
  if (!response.ok) {
    // The server names which sign-in a 401 is about (and has already cleared its cookie); end only that one.
    if (response.status === 401 && accounts.includes(data.account)) endLocalSession(data.account);
    throw new ApiError(data.message || "Request failed", response.status, typeof data.reason === "string" ? data.reason : undefined);
  }
  return data as T;
}
