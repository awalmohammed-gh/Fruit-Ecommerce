/**
 * ActionCenter: "Needs Your Attention" on the admin dashboard, the seller's Home page and the rider's dashboard.
 * Module: components/dashboard. Used by pages/admin/AdminDashboard.tsx, pages/seller/SellerOverview.tsx and
 * pages/delivery/DeliveryDashboard.tsx; the server decides every item for the signed-in account
 * (backend services/actionCenter.ts), this only shows them.
 *
 * Props:
 * - cacheKey: names the account (and anything that should ask again when it changes); null asks nothing.
 * - load(status, limit): the account's list (platformAdminApi.attention, sellerApi.attention, deliveryApi.attention).
 * - scope: the account's ID (useResource), so one account's list never shows for another.
 * - base: the seller workspace address, for the seller's relative links.
 * - unreadTo: where the unread notices are read; without it (admin, rider: they read them in the bell) the count is a
 *   label that points to the bell. Shown only when there are some.
 * - description: the line under the heading.
 * - look: "card" (seller and rider), or "rows" (the admin dashboard).
 *
 * Shows three tabs with their counts (Pending, In progress, Attended to), the newest SHOWN items of the chosen one,
 * urgent first, and "View all" for up to MOST. Each item: an icon, title, status, description, the record, when, who
 * handled it and any note, and a button to where it is done. Unread notices are a separate link, never a task.
 * Kept current like the sidebar badges: every minute while the tab is visible, and at once when the bell receives new
 * notices. Loading, error (with Try again) and empty ("You're all caught up…") states.
 */
import { useEffect, useState, type ComponentType } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRightIcon, BanknoteIcon, BellIcon, BoxesIcon, CalendarClockIcon, CircleCheckIcon, ClipboardCheckIcon, FlagIcon, HandCoinsIcon,
  PackageIcon, RouteIcon, ShieldCheckIcon, ShoppingBagIcon, SmartphoneIcon, TargetIcon, TruckIcon, UserPlusIcon, type LucideProps,
} from "lucide-react";
import { useResource } from "../../hooks/useResource";
import { useVisiblePolling } from "../../hooks/useVisiblePolling";
import { NEW_NOTICES_EVENT } from "../../utils/navBadges";
import { actionLink, emptyText, fullTime, metaLine, MOST, SHOWN, statusLabel, TASK_STATUSES, type ActionItem, type ActionList, type TaskStatus } from "../../utils/actionCenter";
import styles from "./ActionCenter.module.css";

const EVERY = 60_000;
const icons: Record<string, ComponentType<LucideProps>> = {
  "seller-application": ClipboardCheckIcon, "rider-application": UserPlusIcon, "needs-rider": TruckIcon, assignment: RouteIcon,
  order: ShoppingBagIcon, momo: SmartphoneIcon, shortage: BanknoteIcon, "seller-payment": HandCoinsIcon, listing: ShieldCheckIcon, report: FlagIcon,
  preorder: CalendarClockIcon, restock: BoxesIcon, delivery: PackageIcon,
};

interface Props {
  cacheKey: string | null;
  load: (status: TaskStatus, limit: number) => Promise<ActionList>;
  scope: string | null;
  base?: string;
  unreadTo?: string;
  description?: string;
  /** "rows": the admin dashboard's wide list, one line for each item, with an icon before the heading. */
  look?: "card" | "rows";
}

export default function ActionCenter({ cacheKey, load, scope, base, unreadTo, description = "Work waiting for you, newest first, with anything urgent on top.", look = "card" }: Props) {
  const [status, setStatus] = useState<TaskStatus>("pending");
  const [all, setAll] = useState(false);
  const limit = all ? MOST : SHOWN;
  const list = useResource(cacheKey && `${cacheKey}:${status}:${limit}`, () => load(status, limit), scope);
  const { reload } = list;
  useVisiblePolling(reload, EVERY, cacheKey !== null);
  useEffect(() => {
    if (cacheKey === null) return;
    window.addEventListener(NEW_NOTICES_EVENT, reload);
    return () => window.removeEventListener(NEW_NOTICES_EVENT, reload);
  }, [cacheKey, reload]);

  if (cacheKey === null) return null;
  const data = list.data;
  // While another tab loads, the counts stay and the list waits.
  const current = data && data.status === status ? data : null;
  const total = data?.counts[status] ?? 0;
  const choose = (next: TaskStatus) => { setStatus(next); setAll(false); };

  return (
    <section className={`${styles.center} ${look === "rows" ? styles.rows : ""}`} aria-labelledby="attention-heading">
      <div className={styles.head}>
        {look === "rows" && <span className={styles.headIcon} aria-hidden="true"><TargetIcon /></span>}
        <div className={styles.heading}>
          <h2 id="attention-heading">Needs Your Attention</h2>
          <p>{description}</p>
        </div>
        {!!data?.unread && (unreadTo
          ? <Link to={unreadTo} className={styles.unread}><BellIcon aria-hidden="true" />{data.unread} unread {data.unread === 1 ? "notice" : "notices"}</Link>
          : <span className={styles.unread}><BellIcon aria-hidden="true" />{data.unread} unread {data.unread === 1 ? "notice" : "notices"} in the bell</span>)}
      </div>
      <div className={styles.tabs} role="tablist" aria-label="Show tasks">
        {TASK_STATUSES.map((key) => (
          <button key={key} type="button" role="tab" data-status={key} id={`attention-tab-${key}`} aria-selected={status === key} aria-controls="attention-panel"
            className={styles.tab} onClick={() => choose(key)}>
            {statusLabel[key]}
            {data && <span className={styles.count} aria-label={`${data.counts[key]} items`}>{data.counts[key] > 99 ? "99+" : data.counts[key]}</span>}
          </button>
        ))}
      </div>
      <div id="attention-panel" role="tabpanel" aria-labelledby={`attention-tab-${status}`} aria-busy={list.loading}>
        {list.error && !current ? (
          <div className={styles.problem} role="alert">
            <p>We couldn't load this list. {list.error}</p>
            <button type="button" className={styles.retry} onClick={reload}>Try again</button>
          </div>
        ) : !current ? (
          <div aria-label="Loading">{[0, 1, 2].map((n) => <div key={n} className={styles.skeleton} />)}</div>
        ) : current.items.length === 0 ? (
          <div className={styles.empty}><CircleCheckIcon aria-hidden="true" /><p>{emptyText(status, current.recentDays)}</p></div>
        ) : (
          <ul className={styles.list}>
            {current.items.map((item) => <Item key={item.id} item={item} base={base} />)}
          </ul>
        )}
      </div>
      {current && total > SHOWN && (
        <div className={styles.foot}>
          <span>{all ? (total > MOST ? `Showing the newest ${MOST} of ${total}. The pages linked above list them all.` : `Showing all ${total}.`) : `Showing ${SHOWN} of ${total}.`}</span>
          <button type="button" className={styles.more} onClick={() => setAll((value) => !value)}>{all ? "Show fewer" : `View all (${total})`}</button>
        </div>
      )}
    </section>
  );
}

function Item({ item, base }: { item: ActionItem; base?: string | undefined }) {
  const Icon = icons[item.kind] ?? CircleCheckIcon;
  return (
    <li className={`${styles.item} ${item.urgent ? styles.urgent : ""}`}>
      <span className={styles.icon}><Icon aria-hidden="true" /></span>
      <div className={styles.body}>
        <div className={styles.titleRow}>
          <h3 className={styles.title}>{item.title}</h3>
          {item.urgent && item.status !== "resolved"
            ? <span className={`${styles.pill} ${styles.pillUrgent}`}>Urgent · {statusLabel[item.status]}</span>
            : <span className={styles.pill} data-status={item.status}>{statusLabel[item.status]}</span>}
        </div>
        <p className={styles.description}>{item.description}</p>
        {item.note && <p className={styles.note}>{item.note}</p>}
        <p className={styles.meta}><time dateTime={item.at} title={fullTime(item.at)}>{metaLine(item)}</time></p>
      </div>
      {item.action && (
        <Link to={actionLink(item.action.to, base)} className={styles.action} aria-label={`${item.action.label}: ${item.title}, ${item.reference}`}>
          {item.action.label}<ArrowRightIcon aria-hidden="true" />
        </Link>
      )}
    </li>
  );
}
