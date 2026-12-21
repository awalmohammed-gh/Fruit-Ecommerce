/**
 * Which accounts turned push notifications on in this browser, and for which subscription. Module: pwa. No imports, so
 * the app start (pwa/serviceWorker.ts) and sign-out (the auth contexts) can check it without loading pwa/push.ts.
 * Only account types and the subscription's address are kept here; nothing private.
 */
import type { Account } from '../frontApisRoute/session';

const KEY = 'greenfarm-push';
export interface PushMemory { accounts: Account[]; endpoint: string; checkedAt: number }
const empty: PushMemory = { accounts: [], endpoint: '', checkedAt: 0 };

export function pushMemory(): PushMemory {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<PushMemory> | null;
    if (!saved || !Array.isArray(saved.accounts)) return empty;
    return { accounts: saved.accounts.filter((account): account is Account => account === 'customer' || account === 'admin' || account === 'partner'),
      endpoint: typeof saved.endpoint === 'string' ? saved.endpoint : '', checkedAt: Number(saved.checkedAt) || 0 };
  } catch { return empty; }
}
export function savePushMemory(memory: PushMemory) {
  try {
    if (memory.accounts.length) localStorage.setItem(KEY, JSON.stringify(memory));
    else localStorage.removeItem(KEY);
  } catch { /* Storage blocked: the server still has the subscription; sign-out just can't remove it from here. */ }
}
/** Whether `account` (or any account) has push on in this browser. */
export const pushRemembered = (account?: Account) => (account ? pushMemory().accounts.includes(account) : pushMemory().accounts.length > 0);
