/**
 * AdminDeliveryApplications (/admin/delivery/applications): people who want to deliver for GreenFarm, as a desk: the
 * applicants on the left, the open file on the right (feature: platform administration, delivery). Module: pages/admin;
 * its parts are in pages/admin/delivery. Pending comes first, because it is the work queue. On smaller screens the file
 * opens in a window. The filters are in the address.
 * API: deliveryAdminApi applications, overview (which regions need riders), and in ApplicationFile the file and the
 * decisions (needs delivery:write; the server checks it).
 */
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { BanIcon, CircleCheckBigIcon, CircleXIcon, ClipboardCheckIcon, ClockIcon, HourglassIcon, MapPinIcon, RotateCcwIcon, TruckIcon, UsersRoundIcon } from "lucide-react";
import { ApplicationStatusBadge } from "../../components/admin/Badge";
import { SearchInput } from "../../components/admin/Filters";
import { EmptyState, ErrorState, LoadingState } from "../../components/admin/States";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useAdminPreferences } from "../../context/AdminPreferencesContext";
import { ghanaRegions } from "../../frontApisRoute/addresses";
import { adminCan } from "../../frontApisRoute/auth";
import { deliveryAdminApi, type ApplicationRow, type ApplicationStatus } from "../../frontApisRoute/delivery";
import { adminLive, DELIVERY_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import { useMedia } from "../../hooks/useMedia";
import { useResource } from "../../hooks/useResource";
import { timeAgo } from "../../utils/actionCenter";
import { TRANSPORT_LABEL } from "../../utils/delivery";
import ApplicationFile from "./delivery/ApplicationFile";
import { AREAS, TRANSPORTS } from "./delivery/areas";
import DeliveryHero from "./delivery/DeliveryHero";
import FigureCards, { type FigureCard } from "./delivery/FigureCards";
import { TRANSPORT_ICON } from "./delivery/transport";
import { useAdminStats } from "./lib/AdminStats";
import { initials, isLate } from "./lib/deliveryPage";
import { date } from "./lib/format";
import { Pick } from "./orders/OrderFilters";
import OrderPager from "./orders/OrderPager";
import list from "./orders/orders.module.css";
import styles from "./delivery/people.module.css";

type Tab = ApplicationStatus | "all";
const TABS: ({ value: Tab } & Omit<FigureCard, "value" | "to" | "open">)[] = [
  { value: "Pending", tone: "amber", icon: HourglassIcon, label: "To review", note: "Waiting for an answer" },
  { value: "Approved", tone: "green", icon: CircleCheckBigIcon, label: "Approved", note: "Deliver for GreenFarm" },
  { value: "Rejected", tone: "red", icon: CircleXIcon, label: "Rejected", note: "May apply again" },
  { value: "Suspended", tone: "plain", icon: BanIcon, label: "Suspended", note: "Stopped for now" },
  { value: "all", tone: "blue", icon: UsersRoundIcon, label: "Everyone", note: "Every application" },
];
const EMPTY: Record<Tab, string> = { Pending: "No application is waiting", Approved: "Nobody is approved yet", Rejected: "Nobody was rejected", Suspended: "Nobody is suspended", all: "No applications yet" };

/** One person in the list: name, place, transport, and since when they wait or where they stand. */
function Applicant({ row, open, onOpen }: { row: ApplicationRow; open: boolean; onOpen: () => void }) {
  const Transport = TRANSPORT_ICON[row.transportType], late = isLate(row);
  return (
    <li><button type="button" aria-current={open || undefined} onClick={onOpen}>
      <span className={styles.bigFace} aria-hidden="true">{initials(row.fullName)}</span>
      <span><b>{row.fullName}</b><small>{row.city}, {row.region}</small><small><Transport aria-hidden="true" />{row.vehicleType || TRANSPORT_LABEL[row.transportType]}</small></span>
      <span>{row.applicationStatus === "Pending" ? <em data-late={late || undefined}><ClockIcon aria-hidden="true" />{timeAgo(row.createdAt)}</em> : <ApplicationStatusBadge status={row.applicationStatus} activated={row.accountActivated} />}
        <small title={date(row.createdAt, true)}>{row.applicationStatus === "Pending" ? (late ? "Waiting long" : "New") : date(row.createdAt)}</small></span>
    </button></li>
  );
}

export default function AdminDeliveryApplications() {
  const { preferences } = useAdminPreferences();
  const { admin } = useAdminAuth();
  const stats = useAdminStats();
  const [params, setParams] = useSearchParams();
  // The file someone chose, and in which tab: another tab starts with its own first file.
  const [opened, setOpened] = useState<{ id: string; tab: string } | null>(null);
  const beside = useMedia("(min-width: 1200px)");

  const one = (key: string, choices: readonly string[]) => { const value = params.get(key) ?? ""; return choices.includes(value) ? value : ""; };
  const { value: tab } = TABS.find(({ value }) => value === params.get("status")) ?? TABS[0]!;
  const q = params.get("q") ?? "", region = one("area", ghanaRegions), transport = one("transport", Object.keys(TRANSPORT_LABEL));
  const rows = Number(params.get("rows")), query = {
    status: tab === "all" ? ("" as const) : tab, q, region, transport, page: Math.max(1, Math.floor(Number(params.get("page"))) || 1), limit: rows >= 1 && rows <= 100 ? Math.floor(rows) : preferences.pageSize,
  };
  const applications = useResource(`applications:${JSON.stringify(query)}`, () => deliveryAdminApi.applications(query));
  const overview = useResource("delivery-overview", deliveryAdminApi.overview);
  // New applications, and decisions made by other staff, show within seconds.
  useLiveChanges(adminCan(admin, ...DELIVERY_DUTIES) ? adminLive(admin?._id) : null, "deliveries", applications.reload);
  const { applications: people, counts, pagination } = applications.data ?? {};
  // Beside the list the first file is open by itself; one that was decided stays open until another is chosen.
  const file = (opened?.tab === tab ? opened.id : null) ?? (beside ? people?.[0]?._id : null) ?? null;

  const address = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== "page") next.delete("page");
    return next;
  };
  const setFilter = (key: string, value: string) => { setOpened(null); setParams(address(key, value), { replace: key !== "page" }); };
  const cards = counts ? TABS.map(({ value, ...card }): FigureCard => ({ ...card, value: counts[value], to: `/admin/delivery/applications?${address("status", value)}`, open: tab === value })) : null;
  const narrowed = !!(q || region || transport);
  const opening = file && <ApplicationFile key={file} id={file} need={overview.data?.overview.areas} onChanged={() => { setOpened({ id: file, tab }); applications.reload(); overview.reload(); stats.refresh("applications"); }}
    {...(beside ? {} : { onClose: () => setOpened(null) })} />;

  return (
    <>
      <DeliveryHero icon={ClipboardCheckIcon} title="Delivery Applications" text="Meet the people who want to deliver for GreenFarm. Only the ones you approve can sign in and take orders." />
      {(counts || applications.loading) && <FigureCards label="Applications by answer" cards={cards} slots={5} />}
      <div className={styles.review}>
        <section className={styles.queue} aria-label="Applicants">
          <div className={`${list.filters} ${styles.queueFilters}`}>
            <SearchInput label="Search applications" placeholder="Search by name, email or phone" value={q} onChange={(value) => setFilter("q", value)} />
            <Pick plain icon={MapPinIcon} name="Area" value={region} options={AREAS} onChange={(value) => setFilter("area", value)} />
            <Pick plain icon={TruckIcon} name="Transport" value={transport} options={TRANSPORTS} onChange={(value) => setFilter("transport", value)} />
            {narrowed && <button type="button" className={list.clear} onClick={() => { setOpened(null); setParams(tab === "Pending" ? {} : { status: tab }); }}><RotateCcwIcon aria-hidden="true" /> Clear filters</button>}
          </div>
          {applications.error && !people ? <ErrorState message={applications.error} onRetry={applications.reload} /> : !people ? <LoadingState label="Loading applications" />
            : !people.length ? <EmptyState icon={ClipboardCheckIcon} title={narrowed ? "Nobody matches" : EMPTY[tab]} text={narrowed ? "Try another search, or clear the filters." : tab === "Pending" ? "New applications from /delivery-partner/apply appear here by themselves." : undefined} />
            : <ul className={styles.applicants}>{people.map((row) => <Applicant key={row._id} row={row} open={file === row._id} onOpen={() => setOpened({ id: row._id, tab })} />)}</ul>}
          {pagination && <OrderPager pagination={pagination} noun="application" onPage={(next) => setFilter("page", String(next))} onRows={(size) => setFilter("rows", size)} />}
        </section>
        {beside && (opening || <div className={styles.noFile}><ClipboardCheckIcon aria-hidden="true" /><p>Open an application to read it here.</p></div>)}
      </div>
      {!beside && opening}
    </>
  );
}
