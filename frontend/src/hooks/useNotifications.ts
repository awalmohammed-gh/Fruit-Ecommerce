/**
 * useNotifications(account, ownerId): the notification bell's state for one signed-in account. Module: hooks; used by
 * NotificationBell. Creates one NotificationStore (utils/notificationStore.ts) per account and owner, so a change of
 * account always gets a new, empty store, and subscribes to it.
 * New notices are also announced on window (NEW_NOTICES_EVENT), so the sidebar badges count again without waiting.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { notificationsApi } from '../frontApisRoute/notifications';
import type { Account } from '../frontApisRoute/session';
import { NotificationStore } from '../utils/notificationStore';
import { NEW_NOTICES_EVENT, PUSH_EVENT } from '../utils/navBadges';

export function useNotifications(account: Account, ownerId: string) {
  const store = useMemo(() => new NotificationStore(notificationsApi(account, ownerId), ownerId, {
    visible: () => document.visibilityState !== 'hidden',
    onVisibilityChange: (listener) => { document.addEventListener('visibilitychange', listener); return () => document.removeEventListener('visibilitychange', listener); },
    schedule: (callback, delay) => window.setTimeout(callback, delay),
    cancel: (handle) => window.clearTimeout(handle as number),
    onNew: () => window.dispatchEvent(new Event(NEW_NOTICES_EVENT)),
  }), [account, ownerId]);
  // A push notification arrived while the app is open: the bell asks for it now, not at its next poll.
  useEffect(() => {
    window.addEventListener(PUSH_EVENT, store.refresh);
    return () => window.removeEventListener(PUSH_EVENT, store.refresh);
  }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return { ...state, refresh: store.refresh, newest: store.newest, older: store.older, read: store.read, readVisible: store.readVisible, dismiss: store.dismiss, readSelected: store.readSelected, dismissSelected: store.dismissSelected };
}
