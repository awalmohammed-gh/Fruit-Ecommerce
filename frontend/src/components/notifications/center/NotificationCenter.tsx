/**
 * NotificationCenter: the Notification Center page body, shared by the seller workspace (SellerNotifications) and
 * management (AdminNotifications). Module: components/notifications/center.
 *
 * What it shows: a heading with a ringing bell; tabs (Inbox and the page's own, such as Notification Settings);
 * on the inbox, Mark all as read, Delete selected (with a confirm step), a chip per kind with counts, a search box,
 * the notices under Today, Yesterday and Earlier, and the page's side column (push on this device, a safety note).
 * Each notice: a tick box, an icon in its kind's colour, title, "Action required" when the server says so, message,
 * time, a button that says where it goes, and a menu (Mark as read or unread, Delete). Opening a notice marks it read.
 *
 * Props: subtitle, kinds (the chips, in order), source (the account's inbox calls; keep it stable with useMemo),
 * actionFor and iconFor (per notice), onUnreadChange (keeps the sidebar badge or bell in step), aside (the side column;
 * it receives a function that opens the first extra tab), tabs (the extra tabs), emptyText.
 * State: the chosen chip, the search words (sent 300 ms after typing stops), the loaded notices and counts, the ticked
 * notices, and what is running. The tab is in the address (?tab=settings), so it can be linked to.
 * Refreshes by itself when a push arrives, when the bell finds new notices and when the window comes back into view.
 *
 * Security: display only. The server picks the notices from the signed-in account and refuses or skips anything else.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowRightIcon, BellIcon, CalendarDaysIcon, CheckCheckIcon, InboxIcon, MailIcon, MailOpenIcon, MoreVerticalIcon,
  SearchIcon, SearchXIcon, Trash2Icon, XIcon, type LucideIcon,
} from "lucide-react";
import toast, { errorMessage } from "../../toast/toast";
import type { InboxCounts, InboxFilter, InboxNotice, InboxPage } from "../../../frontApisRoute/inbox";
import { useClickOutside } from "../../../hooks/useClickOutside";
import { NEW_NOTICES_EVENT, PUSH_EVENT } from "../../../utils/navBadges";
import { byDay, timeLabel, type NoticeAction } from "./inboxDisplay";
import { HeroBell, HeroHills } from "./art";
import s from "./center.module.css";

export interface CenterKind { key: string; label: string; icon: LucideIcon }
export interface CenterTab { key: string; label: string; icon: LucideIcon; content: ReactNode }
export interface CenterSource<Notice extends InboxNotice> {
  list: (filter: InboxFilter) => Promise<InboxPage<Notice>>;
  read: (id: string) => Promise<{ unreadCount: number }>;
  unread: (id: string) => Promise<{ unreadCount: number }>;
  readAll: () => Promise<{ unreadCount: number }>;
  dismiss: (ids: string[]) => Promise<{ unreadCount: number }>;
}

interface Loaded<Notice> { notices: Notice[]; counts: InboxCounts; nextBefore: number | null }

/** Counts after one notice changes between read and unread. */
function recount(counts: InboxCounts, kind: string, change: 1 | -1): InboxCounts {
  const current = counts.kinds[kind] ?? { total: 0, unread: 0 };
  return { ...counts, unread: Math.max(0, counts.unread + change), kinds: { ...counts.kinds, [kind]: { ...current, unread: Math.max(0, current.unread + change) } } };
}

/** The search words, once typing has stopped for 300 ms. */
function useSettled(value: string, delay = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

/** The ⋮ menu of one notice. Closes on a click outside, on Escape and after a choice. */
function RowMenu({ title, isRead, disabled, onToggleRead, onDelete }: {
  title: string; isRead: boolean; disabled: boolean; onToggleRead: () => void; onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(root, close, open);
  const choose = (work: () => void) => { setOpen(false); work(); };
  return (
    <div ref={root} className={s.menuWrap} onKeyDown={(event) => { if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); button.current?.focus(); } }}>
      <button ref={button} type="button" className={s.menuButton} aria-haspopup="menu" aria-expanded={open} aria-label={`More for ${title}`} disabled={disabled} onClick={() => setOpen((value) => !value)}>
        <MoreVerticalIcon aria-hidden="true" />
      </button>
      {open && (
        <div className={s.menu} role="menu">
          <button type="button" role="menuitem" autoFocus onClick={() => choose(onToggleRead)}>
            {isRead ? <MailIcon aria-hidden="true" /> : <MailOpenIcon aria-hidden="true" />}{isRead ? "Mark as unread" : "Mark as read"}
          </button>
          <button type="button" role="menuitem" className={s.menuDanger} onClick={() => choose(onDelete)}>
            <Trash2Icon aria-hidden="true" />Delete
          </button>
        </div>
      )}
    </div>
  );
}

export default function NotificationCenter<Notice extends InboxNotice>({ subtitle, kinds, source, actionFor, iconFor, onUnreadChange, aside, tabs, emptyText }: {
  subtitle: string;
  kinds: readonly CenterKind[];
  source: CenterSource<Notice>;
  actionFor: (notice: Notice) => NoticeAction | null;
  iconFor: (notice: Notice) => LucideIcon;
  onUnreadChange: (count: number) => void;
  aside: (openSettings: () => void) => ReactNode;
  tabs: readonly CenterTab[];
  emptyText: string;
}) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = tabs.some((entry) => entry.key === params.get("tab")) ? params.get("tab")! : "inbox";
  const showTab = useCallback((key: string) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (key === "inbox") next.delete("tab"); else next.set("tab", key);
    return next;
  }, { replace: true }), [setParams]);
  const openSettings = useCallback(() => { if (tabs[0]) showTab(tabs[0].key); }, [showTab, tabs]);

  const [kind, setKind] = useState<string | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [words, setWords] = useState("");
  const q = useSettled(words.trim());
  // The answer for one filter (key). Until the answer for the current filter comes, the page shows it is loading.
  const key = JSON.stringify([kind, unreadOnly, q]);
  const [result, setResult] = useState<{ key: string; data: Loaded<Notice> | null; error: string } | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  // A newer request makes an older answer arrive to nobody (live = false), so a slow answer never replaces a newer one.
  useEffect(() => {
    let live = true;
    source.list({ kind, unread: unreadOnly, q }).then((page) => {
      if (!live) return;
      setResult({ key, data: { notices: page.notifications, counts: page.counts, nextBefore: page.nextBefore }, error: "" });
      setSelected((current) => new Set([...current].filter((id) => page.notifications.some((notice) => notice._id === id))));
      setMoreError("");
      onUnreadChange(page.unreadCount);
    }, (failure) => {
      if (live) setResult((current) => ({ key, data: current?.data ?? null, error: errorMessage(failure, "We couldn't load your notifications.") }));
    });
    return () => { live = false; };
  }, [source, kind, unreadOnly, q, key, version, onUnreadChange]);
  const data = result?.data ?? null;
  const loading = result?.key !== key;
  const error = result?.key === key ? result.error : "";
  /** Changes the loaded notices in place (read marks, older pages). */
  const setData = (change: (current: Loaded<Notice>) => Loaded<Notice>) => setResult((current) => (current?.data ? { ...current, data: change(current.data) } : current));

  // New notices: a push while the page is open, the bell's own poll, or coming back to this window.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState !== "hidden") reload(); };
    window.addEventListener(PUSH_EVENT, refresh);
    window.addEventListener(NEW_NOTICES_EVENT, refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener(PUSH_EVENT, refresh);
      window.removeEventListener(NEW_NOTICES_EVENT, refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload]);

  const loadMore = async () => {
    if (!data?.nextBefore) return;
    setMoreLoading(true);
    setMoreError("");
    try {
      const page = await source.list({ kind, unread: unreadOnly, q, before: data.nextBefore });
      setData((current) => ({ ...current, notices: [...current.notices, ...page.notifications.filter((notice) => !current.notices.some((shown) => shown._id === notice._id))], nextBefore: page.nextBefore }));
    } catch (failure) {
      setMoreError(errorMessage(failure, "We couldn't load older notifications."));
    } finally {
      setMoreLoading(false);
    }
  };

  /** Shows the notice as read or unread at once; the server's answer brings the true count. */
  const setRead = (notice: Notice, isRead: boolean) => setData((current) => ({
    ...current,
    notices: current.notices.map((entry) => (entry._id === notice._id ? { ...entry, isRead } : entry)),
    counts: recount(current.counts, notice.kind, isRead ? -1 : 1),
  }));

  const open = (notice: Notice, to?: string) => {
    if (!notice.isRead) {
      setRead(notice, true);
      // Reading is a convenience: the page still opens if it fails.
      source.read(notice._id).then((result) => onUnreadChange(result.unreadCount), () => undefined);
    }
    if (to) navigate(to);
  };

  const toggleRead = async (notice: Notice) => {
    const isRead = !notice.isRead;
    setRead(notice, isRead);
    try {
      onUnreadChange((await (isRead ? source.read(notice._id) : source.unread(notice._id))).unreadCount);
    } catch (failure) {
      setRead({ ...notice, isRead }, !isRead);
      toast.error(errorMessage(failure, "We couldn't change that notification."));
    }
  };

  const remove = async (ids: string[]) => {
    setBusy(true);
    try {
      onUnreadChange((await source.dismiss(ids)).unreadCount);
      toast.success(ids.length === 1 ? "Notification deleted" : `${ids.length} notifications deleted`);
      setSelected(new Set());
      setConfirming(false);
      reload();
    } catch (failure) {
      toast.error(errorMessage(failure, "We couldn't delete those notifications."));
    } finally {
      setBusy(false);
    }
  };

  const readAll = async () => {
    setBusy(true);
    try {
      onUnreadChange((await source.readAll()).unreadCount);
      reload();
    } catch (failure) {
      toast.error(errorMessage(failure, "We couldn't mark your notifications as read."));
    } finally {
      setBusy(false);
    }
  };

  const pick = (next: { kind?: string | null; unread?: boolean }) => {
    setKind(next.kind ?? null);
    setUnreadOnly(!!next.unread);
    setConfirming(false);
  };

  const notices = useMemo(() => data?.notices ?? [], [data]);
  const groups = useMemo(() => byDay(notices), [notices]);
  const counts = data?.counts;
  const filtered = !!kind || unreadOnly || !!q;
  const allTicked = notices.length > 0 && notices.every((notice) => selected.has(notice._id));
  const tick = (id: string, on: boolean) => setSelected((current) => {
    const next = new Set(current);
    if (on) next.add(id); else next.delete(id);
    return next;
  });

  const tools = (
    <div className={s.tools}>
      <button type="button" className={s.ghost} disabled={busy || !counts?.unread} onClick={() => void readAll()}>
        <CheckCheckIcon aria-hidden="true" />Mark all as read
      </button>
      {confirming ? (
        <span className={s.confirm} role="group" aria-label="Confirm deleting">
          Delete {selected.size} {selected.size === 1 ? "notification" : "notifications"}?
          <button type="button" className={`${s.ghost} ${s.confirmYes}`} disabled={busy} onClick={() => void remove([...selected])}>{busy ? "Deleting…" : "Delete"}</button>
          <button type="button" className={s.ghost} disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
        </span>
      ) : (
        <button type="button" className={`${s.ghost} ${s.danger}`} disabled={busy || !selected.size} onClick={() => setConfirming(true)}>
          <Trash2Icon aria-hidden="true" />Delete selected{selected.size ? ` (${selected.size})` : ""}
        </button>
      )}
    </div>
  );

  const inbox = (
    <>
      <div className={s.filters}>
        <div className={s.chips} role="group" aria-label="Show">
          <button type="button" className={s.chip} aria-pressed={!kind && !unreadOnly} onClick={() => pick({})}>
            All{counts && <span className={s.chipCount}>{counts.all}</span>}
          </button>
          <button type="button" className={s.chip} aria-pressed={unreadOnly} onClick={() => pick({ unread: true })}>
            Unread{counts && <span className={s.chipCount}>{counts.unread}</span>}
          </button>
          {kinds.map(({ key, label, icon: Icon }) => {
            const waiting = counts?.kinds[key]?.unread ?? 0;
            return (
              <button key={key} type="button" className={s.chip} aria-pressed={kind === key} onClick={() => pick({ kind: key })}>
                <Icon aria-hidden="true" />{label}
                {waiting > 0 && <><span className={s.chipDot} aria-hidden="true" /><span className="sr-only">, {waiting} unread</span></>}
              </button>
            );
          })}
        </div>
      </div>

      <div className={s.layout}>
        <section className={`${s.card} ${s.list}`} aria-label="Notifications" aria-busy={loading || undefined}>
          <div className={s.listHead}>
            {data && !loading && notices.length > 0 && <label><input type="checkbox" className={s.check} checked={allTicked} onChange={(event) => setSelected(event.target.checked ? new Set(notices.map((notice) => notice._id)) : new Set())} />Select all shown</label>}
            <label className={s.search}>
              <span className="sr-only">Search notifications</span>
              <SearchIcon aria-hidden="true" />
              <input type="search" value={words} maxLength={80} placeholder="Search notifications…" onChange={(event) => { setWords(event.target.value); setConfirming(false); }} />
              {words && <button type="button" className={s.clear} aria-label="Clear search" onClick={() => setWords("")}><XIcon aria-hidden="true" /></button>}
            </label>
          </div>
          {error && !data ? (
            <div className={s.state} role="alert">
              <BellIcon aria-hidden="true" /><h2>Notifications didn't load</h2><p>{error}</p>
              <button type="button" className={s.ghost} onClick={() => reload()}>Try again</button>
            </div>
          ) : !data || (loading && !error) ? (
            <div className={s.rows} aria-label="Loading notifications">{[0, 1, 2, 3].map((row) => <span key={row} className={s.skeleton} />)}</div>
          ) : notices.length === 0 ? (
            filtered ? (
              <div className={s.state}>
                <SearchXIcon aria-hidden="true" /><h2>Nothing here</h2>
                <p>{q ? `No notifications match "${q}".` : "No notifications of this kind."}</p>
                <button type="button" className={s.ghost} onClick={() => { pick({}); setWords(""); }}>Show all notifications</button>
              </div>
            ) : (
              <div className={s.state}><InboxIcon aria-hidden="true" /><h2>You're all caught up</h2><p>{emptyText}</p></div>
            )
          ) : (
            <>
              {error && <p role="alert" className={s.error}>{error}</p>}
              {groups.map((group) => (
                <div key={group.label}>
                  <h2 className={s.day}>{group.label}</h2>
                  <ul className={s.rows}>
                    {group.notices.map((notice) => {
                      const Icon = iconFor(notice);
                      const action = actionFor(notice);
                      const ticked = selected.has(notice._id);
                      return (
                        <li key={notice._id} className={s.row} data-kind={notice.kind} data-unread={!notice.isRead || undefined}
                          data-action={notice.actionRequired || undefined} data-selected={ticked || undefined}>
                          <input type="checkbox" className={s.check} checked={ticked} aria-label={`Select ${notice.title}`} onChange={(event) => tick(notice._id, event.target.checked)} />
                          <span className={s.icon}><Icon aria-hidden="true" /></span>
                          <button type="button" className={s.body} onClick={() => open(notice, action?.to)}>
                            <span className={s.titleLine}>
                              <span className={s.title}>{notice.title}</span>
                              {!notice.isRead && <span className="sr-only">(unread)</span>}
                              {notice.actionRequired && <span className={s.badge}>Action required</span>}
                            </span>
                            <span className={s.message}>{notice.message}</span>
                            <span className={s.time}><CalendarDaysIcon aria-hidden="true" /><time dateTime={notice.createdAt}>{timeLabel(notice.createdAt)}</time></span>
                          </button>
                          <span className={s.end}>
                            {!notice.isRead && <span className={s.unreadDot} aria-hidden="true" />}
                            {action && (
                              <a href={action.to} className={s.rowAction} data-primary={action.primary || undefined}
                                onClick={(event) => { if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return; event.preventDefault(); open(notice, action.to); }}>
                                {action.label}<ArrowRightIcon aria-hidden="true" />
                              </a>
                            )}
                            <RowMenu title={notice.title} isRead={notice.isRead} disabled={busy}
                              onToggleRead={() => void toggleRead(notice)} onDelete={() => void remove([notice._id])} />
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
              {moreError && <p role="alert" className={s.error}>{moreError}</p>}
              {data.nextBefore !== null && (
                <div className={s.more}>
                  <button type="button" className={s.ghost} disabled={moreLoading} onClick={() => void loadMore()}>{moreLoading ? "Loading…" : "Show older notifications"}</button>
                </div>
              )}
            </>
          )}
        </section>
        <aside className={s.aside} aria-label="Notification options">{aside(openSettings)}</aside>
      </div>
    </>
  );

  const unread = counts?.unread ?? 0;
  return (
    <div className={s.center}>
      <header className={s.hero}>
        <HeroHills />
        <span className={s.heroIcon}><BellIcon aria-hidden="true" /></span>
        <div className={s.heroText}>
          <h1>Notification Center</h1>
          <p>{subtitle}</p>
        </div>
        <HeroBell count={unread} />
      </header>

      <div className={s.bar}>
        <div className={s.tabs} role="tablist" aria-label="Notification Center">
          <button type="button" role="tab" id="nc-tab-inbox" aria-selected={tab === "inbox"} aria-controls="nc-panel" className={s.tab} onClick={() => showTab("inbox")}>
            <MailIcon aria-hidden="true" />Inbox{unread > 0 && <span className={s.tabCount}>{unread}</span>}
          </button>
          {tabs.map(({ key, label, icon: Icon }) => (
            <button key={key} type="button" role="tab" id={`nc-tab-${key}`} aria-selected={tab === key} aria-controls="nc-panel" className={s.tab} onClick={() => showTab(key)}>
              <Icon aria-hidden="true" />{label}
            </button>
          ))}
        </div>
        {tab === "inbox" && tools}
      </div>

      <div id="nc-panel" role="tabpanel" aria-labelledby={`nc-tab-${tab}`} className={s.center}>
        {tab === "inbox" ? inbox : tabs.find((entry) => entry.key === tab)?.content}
      </div>
    </div>
  );
}
