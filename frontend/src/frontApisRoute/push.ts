/**
 * Push notification settings API. Module: frontApisRoute; used by pwa/push.ts. One set of calls per account, under
 * that account's notifications address (backend routes/notificationRoutes.ts, controllers/pushController.ts). The
 * server takes the account from the sign-in cookie; the browser only says which subscription (endpoint) is its own.
 */
import { apiRequest } from './client';
import type { Account } from './session';

/** One kind of notice that can be turned off for push on this device. group: where it is shown. */
export interface PushChoice {
  key: string; label: string; description: string; group: 'shopping' | 'business' | 'delivery' | 'admin'; optIn: boolean; on: boolean;
}
export interface PushStatus {
  /** False when the server has no VAPID keys: push is off, the bell works as always. */
  available: boolean;
  /** The server's public VAPID key (safe to share). */
  publicKey: string | null;
  subscribed: boolean;
  /** "Chrome on Android". */
  device: string | null;
  categories: PushChoice[];
}
export type PushChoices = Record<string, boolean>;

const root = (account: Account) => account === 'admin' ? '/admin/notifications/push' : account === 'partner' ? '/delivery/notifications/push' : '/notifications/push';
const send = (method: string, body: object) => ({ method, body: JSON.stringify(body) });

export const pushApi = (account: Account) => ({
  status: (endpoint: string | null) => apiRequest<PushStatus>(`${root(account)}/status`, send('POST', { endpoint })),
  subscribe: (subscription: PushSubscriptionJSON, choices?: PushChoices) =>
    apiRequest<{ message: string; device: string; categories: PushChoice[] }>(`${root(account)}/subscribe`, send('POST', { subscription, ...(choices && { choices }) })),
  preferences: (endpoint: string, choices: PushChoices) =>
    apiRequest<{ message: string; categories: PushChoice[] }>(`${root(account)}/preferences`, send('PATCH', { endpoint, choices })),
  unsubscribe: (endpoint: string) => apiRequest<{ message: string }>(`${root(account)}/unsubscribe`, send('POST', { endpoint })),
  test: (endpoint: string) => apiRequest<{ message: string }>(`${root(account)}/test`, send('POST', { endpoint })),
});
