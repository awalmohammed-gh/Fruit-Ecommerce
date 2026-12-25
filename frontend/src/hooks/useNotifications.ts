/**
 * useNotifications(account, ownerId): the notification bell's state for one signed-in account. Module: hooks; used by
 * the bell, the phone's Account tab and the Notifications page. They share one NotificationStore
 * (utils/notificationStore.ts) per account, so there is one poll and one count; a change of owner (or of `version`, the
 * account's own notification switches, which decide what the server lists) always gets a new, empty store.
 * New notices are also announced on window (NEW_NOTICES_EVENT), so the sidebar badges count again without waiting.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { notificationsApi } from '../frontApisRoute/notifications';
import type { Account } from '../frontApisRoute/session';
import { NotificationStore } from '../utils/notificationStore';
import { NEW_NOTICES_EVENT, NOTICES_CHANGED_EVENT, PUSH_EVENT } from '../utils/navBadges';

/** A customer's or an administrator's notification switches: turning one on or off changes which notices the server lists. */
export const noticeVersion = (preferences?: { notifications?: object }) => JSON.stringify(preferences?.notifications);

// The newest store of each account only, so a signed-out customer's notices don't stay in memory for the next one.
const stores = new Map<Account, { key: string; store: NotificationStore }>();
function sharedStore(account: Account, ownerId: string, version: string) {
  const key = `${ownerId}:${version}`;
  const saved = stores.get(account);
  if (saved?.key === key) return saved.store;
  const store = new NotificationStore(notificationsApi(account, ownerId), ownerId, {
    visible: () => document.visibilityState !== 'hidden',
    onVisibilityChange: (listener) => { document.addEventListener('visibilitychange', listener); return () => document.removeEventListener('visibilitychange', listener); },
    schedule: (callback, delay) => window.setTimeout(callback, delay),
    cancel: (handle) => window.clearTimeout(handle as number),
    onNew: () => window.dispatchEvent(new Event(NEW_NOTICES_EVENT)),
  });
  stores.set(account, { key, store });
  return store;
}

export function useNotifications(account: Account, ownerId: string, version = '') {
  const store = useMemo(() => sharedStore(account, ownerId, version), [account, ownerId, version]);
  // A push notification arrived while the app is open: the bell asks for it now, not at its next poll.
  // So does a change made on the Notification Center page.
  useEffect(() => {
    window.addEventListener(PUSH_EVENT, store.refresh);
    window.addEventListener(NOTICES_CHANGED_EVENT, store.refresh);
    return () => {
      window.removeEventListener(PUSH_EVENT, store.refresh);
      window.removeEventListener(NOTICES_CHANGED_EVENT, store.refresh);
    };
  }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return { ...state, refresh: store.refresh, newest: store.newest, older: store.older, read: store.read, readVisible: store.readVisible, dismiss: store.dismiss, readSelected: store.readSelected, dismissSelected: store.dismissSelected };
}
