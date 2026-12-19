/**
 * NotificationBell: the bell and notification panel in the store, admin and delivery portal headers. Module: components/notifications.
 *
 * Shows the newest notices with their icons, opens what a notice is about, marks notices read, and in select mode
 * marks or deletes several (after a confirm step). Keyboard: Escape steps back one level, focus follows the controls.
 * Props: account ("customer", "admin" or "partner"), ownerId (the signed-in account), indicator. Each header shows
 * the bell only while someone is signed in, so a change of account always starts a new one.
 * Hooks: useNotifications (one in-memory NotificationStore per account, which drops any answer for another owner).
 */
import { useCallback, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { BellIcon, CheckCheckIcon, CreditCardIcon, ListChecksIcon, MegaphoneIcon, PackageIcon, PackageOpenIcon, ShieldAlertIcon, Trash2Icon, TruckIcon, UserPlusIcon, XIcon, type LucideIcon } from 'lucide-react';
import type { Account } from '../../frontApisRoute/session';
import type { AppNotification } from '../../frontApisRoute/notifications';
import { useNotifications } from '../../hooks/useNotifications';
import { useClickOutside } from '../../hooks/useClickOutside';
import s from './notifications.module.css';

// Admin notice types (backend ADMIN_ALERTS) get their own icons; anything else falls back to the bell.
const ICONS = new Map<string, LucideIcon>([
  ['order', PackageIcon], ['new-order', PackageIcon], ['payment', CreditCardIcon], ['promotion', MegaphoneIcon],
  ['low-stock', PackageOpenIcon], ['delivery-failed', TruckIcon], ['delivery-application', UserPlusIcon], ['system-alert', ShieldAlertIcon],
]);

export default function NotificationBell({ account, ownerId, indicator = "count" }: { account: Account; ownerId: string; indicator?: "count" | "dot" }) {
  const notifications = useNotifications(account, ownerId);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const navigate = useNavigate();
  // Select mode: tick notices, then mark them read or delete them (after a confirm step).
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const stopSelecting = useCallback(() => { setSelecting(false); setSelected(new Set()); setConfirming(false); }, []);
  // Keyboard focus follows the controls as they swap, so Escape and Tab keep working inside the panel.
  const closeButton = useRef<HTMLButtonElement>(null), selectButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null), confirmButton = useRef<HTMLButtonElement>(null), selectAll = useRef<HTMLInputElement>(null);
  const startSelecting = () => { flushSync(() => setSelecting(true)); focusFirst(selectAll, closeButton); };
  const focusFirst = (...targets: RefObject<HTMLElement | null>[]) => targets.map((target) => target.current).find((element) => element && !(element as HTMLButtonElement).disabled)?.focus();
  const openConfirm = () => { flushSync(() => setConfirming(true)); focusFirst(confirmButton); };
  const cancelConfirm = () => { flushSync(() => setConfirming(false)); focusFirst(deleteButton, closeButton); };
  const leaveSelecting = () => { flushSync(stopSelecting); focusFirst(selectButton, closeButton); };
  const close = useCallback(() => { setOpen(false); stopSelecting(); }, [stopSelecting]);
  useClickOutside(root, close, open);
  // Only notices still on screen count: one removed by another tab or page change can't be acted on by mistake.
  const chosen = notifications.notifications.filter((item) => selected.has(item._id)).map((item) => item._id);
  const allChosen = chosen.length > 0 && chosen.length === notifications.notifications.length;
  const chosenUnread = notifications.notifications.some((item) => selected.has(item._id) && !item.isRead);
  const toggle = (id: string) => setSelected((previous) => { const next = new Set(previous); if (!next.delete(id)) next.add(id); return next; });
  const toggleAll = () => setSelected(allChosen ? new Set() : new Set(notifications.notifications.map((item) => item._id)));
  const readChosen = async () => { try { await notifications.readSelected(chosen); leaveSelecting(); } catch { /* The panel shows the error; the selection stays. */ } };
  const deleteChosen = async () => { try { await notifications.dismissSelected(chosen); leaveSelecting(); } catch { cancelConfirm(); } };
  const plural = (count: number) => `${count} notification${count === 1 ? '' : 's'}`;
  // Escape steps back one level: confirm, then select mode, then the panel. Handled here, so the page-wide
  // Escape (useClickOutside) doesn't also close the panel.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !open) return;
    event.stopPropagation();
    if (confirming) cancelConfirm();
    else if (selecting) leaveSelecting();
    else { close(); button.current?.focus(); }
  };
  const activate = async (item: AppNotification) => {
    try {
      const completed = await notifications.read(item._id);
      if (completed && item.link) { setOpen(false); navigate(item.link); }
    } catch { /* The panel displays the server error and keeps the notification available. */ }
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
    {open && <section id={panelId} className={s.panel} aria-label="Notifications">
      <header className={s.header}><div><h2>Notifications</h2><p>{notifications.unreadCount} unread</p></div>
        <button ref={closeButton} type="button" className={s.iconButton} aria-label="Close notifications" onClick={() => { close(); button.current?.focus(); }}><XIcon size={18} aria-hidden="true" /></button>
      </header>
      {notifications.error && <p className={s.error} role="alert">{notifications.error} <button type="button" onClick={notifications.refresh}>Retry</button></p>}
      {confirming ? <div className={`${s.toolbar} ${s.confirm}`} role="group" aria-label="Confirm delete">
        <span role="alert">Delete {plural(chosen.length)}? This can’t be undone.</span>
        <div className={s.actions}>
          <button type="button" className={s.quiet} disabled={notifications.saving} onClick={cancelConfirm}>Cancel</button>
          <button ref={confirmButton} type="button" className={s.danger} disabled={notifications.saving || !chosen.length} onClick={() => { void deleteChosen(); }}><Trash2Icon size={14} aria-hidden="true" />Delete</button>
        </div>
      </div> : selecting ? <div className={s.toolbar}>
        <label className={s.selectAll}>
          <input type="checkbox" checked={allChosen} disabled={!notifications.notifications.length || notifications.saving}
            ref={(box) => { selectAll.current = box; if (box) box.indeterminate = chosen.length > 0 && !allChosen; }} onChange={toggleAll} />
          {chosen.length ? `${chosen.length} selected` : 'Select all'}
        </label>
        <div className={s.actions}>
          <button type="button" disabled={notifications.saving || !chosenUnread} onClick={() => { void readChosen(); }}><CheckCheckIcon size={14} aria-hidden="true" />Mark read</button>
          <button ref={deleteButton} type="button" className={s.danger} disabled={notifications.saving || !chosen.length} onClick={openConfirm}><Trash2Icon size={14} aria-hidden="true" />Delete</button>
          <button type="button" className={s.quiet} disabled={notifications.saving} onClick={leaveSelecting}>Cancel</button>
        </div>
      </div> : <div className={s.toolbar}>
        <span>{notifications.history ? 'Earlier notifications' : 'Latest updates'}</span>
        <div className={s.actions}>
          <button ref={selectButton} type="button" disabled={notifications.saving || !notifications.notifications.length} onClick={startSelecting}><ListChecksIcon size={14} aria-hidden="true" />Select</button>
          <button type="button" disabled={notifications.saving || !notifications.notifications.some((item) => !item.isRead)} onClick={() => { void notifications.readVisible().catch(() => {}); }}><CheckCheckIcon size={14} aria-hidden="true" />Mark visible as read</button>
        </div>
      </div>}
      <div className={s.list}>
        {notifications.loading ? <p role="status" className={s.empty}>Loading notifications…</p> : notifications.notifications.length ? <ul>
          {notifications.notifications.map((item) => {
            const Icon = ICONS.get(item.type) ?? BellIcon;
            const copy = <>
                <span className={s.typeIcon}><Icon size={17} aria-hidden="true" /></span>
                <span className={s.copy}><strong>{item.title}{!item.isRead && <span className={s.dot} aria-label="Unread" />}</strong><span>{item.message}</span>
                  <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString('en-GH', { timeZone: 'Africa/Accra', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
                </span>
              </>;
            const picked = selected.has(item._id);
            return <li key={item._id} className={`${s.item} ${item.isRead ? '' : s.unread} ${selecting && picked ? s.picked : ''}`}>
              {selecting
                ? <label className={`${s.content} ${s.pick}`}>
                  <input type="checkbox" checked={picked} disabled={notifications.saving} onChange={() => toggle(item._id)} aria-label={`Select ${item.title}`} />
                  {copy}
                </label>
                : <>
                  <button type="button" className={s.content} disabled={notifications.saving} onClick={() => { void activate(item); }}>{copy}</button>
                  <button type="button" className={s.dismiss} disabled={notifications.saving} aria-label={`Delete ${item.title}`} title="Delete" onClick={() => { void notifications.dismiss(item._id).catch(() => {}); }}><Trash2Icon size={14} aria-hidden="true" /></button>
                </>}
            </li>;
          })}
        </ul> : <p className={s.empty}>{notifications.error ? 'Updates will retry automatically.' : 'You’re all caught up.'}</p>}
      </div>
      <footer className={s.footer}>
        <button type="button" disabled={!notifications.history || notifications.saving} onClick={notifications.newest}>Newest</button>
        <button type="button" disabled={!notifications.hasOlder || notifications.saving} onClick={() => { void notifications.older(); }}>Older notifications</button>
      </footer>
    </section>}
  </div>;
}
