/**
 * NotificationBell: the bell and notification panel in the store, admin and delivery portal headers. Module: components/notifications.
 *
 * The panel's list and its actions are NotificationList. Escape closes the panel once the list has nothing to step back from.
 * Props: account ("customer", "admin" or "partner"), ownerId (the signed-in account), indicator, version (see
 * useNotifications), allLink (a page with every notice, shown as "See all" in the panel: management's Notification Center).
 * Each header shows the bell only while someone is signed in, so a change of account always starts a new one.
 * Hooks: useNotifications (one in-memory NotificationStore per account, which drops any answer for another owner).
 */
import { useCallback, useId, useRef, useState, type KeyboardEvent } from 'react';
import { BellIcon } from 'lucide-react';
import type { Account } from '../../frontApisRoute/session';
import { useNotifications } from '../../hooks/useNotifications';
import { useClickOutside } from '../../hooks/useClickOutside';
import NotificationList from './NotificationList';
import s from './notifications.module.css';

export default function NotificationBell({ account, ownerId, indicator = "count", version, allLink }: { account: Account; ownerId: string; indicator?: "count" | "dot"; version?: string; allLink?: string }) {
  const notifications = useNotifications(account, ownerId, version);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(root, close, open);
  const closeAndReturn = () => { close(); button.current?.focus(); };
  // Handled here, so the page-wide Escape (useClickOutside) doesn't also act.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !open) return;
    event.stopPropagation();
    closeAndReturn();
  };
  return <div ref={root} className={s.root} onKeyDown={onKeyDown}>
    <button ref={button} type="button" className={s.bell} aria-label={`Notifications, ${notifications.unreadCount} unread`} aria-expanded={open} aria-controls={panelId}
      onClick={() => { if (open) close(); else { setOpen(true); notifications.refresh(); } }}>
      <BellIcon aria-hidden="true" size={20} />
      {notifications.unreadCount > 0 && (indicator === "dot"
        ? <span className={s.dot} aria-hidden="true" />
        : <span className={s.badge} aria-hidden="true">{notifications.unreadCount > 99 ? '99+' : notifications.unreadCount}</span>)}
    </button>
    <span className="sr-only" role="status" aria-live="polite">{notifications.unreadCount} unread notifications</span>
    {open && <NotificationList id={panelId} notifications={notifications} onClose={closeAndReturn} onOpened={close} allLink={allLink} />}
  </div>;
}
