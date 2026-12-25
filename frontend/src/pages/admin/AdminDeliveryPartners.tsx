/**
 * AdminDeliveryPartners (/admin/delivery/partners): everyone who delivers for GreenFarm, as cards: who is free, who is
 * carrying orders, who must hand in cash first (feature: platform administration, delivery). Module: pages/admin; its
 * parts are in pages/admin/delivery and its rules in lib/deliveryPage.ts. The filters are in the address.
 * View a person's file (ApplicationFile), and suspend or reactivate them (ReviewDialog, needs delivery:write). Partner
 * records are never deleted, so delivery history stays intact.
 * API: deliveryAdminApi partners (all of them at once; searching happens here), overview (regions) and review.
 */
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowUpDownIcon, BanIcon, BikeIcon, CircleCheckBigIcon, ClipboardCheckIcon, HourglassIcon, MapPinIcon, RotateCcwIcon, TruckIcon, UsersRoundIcon, WalletIcon } from "lucide-react";
import { SearchInput } from "../../components/admin/Filters";
import { EmptyState, ErrorState } from "../../components/admin/States";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import { deliveryAdminApi, type PartnerRow } from "../../frontApisRoute/delivery";
import { adminLive, DELIVERY_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import { useResource } from "../../hooks/useResource";
import ReviewDialog from "./components/ReviewDialog";
import ApplicationFile from "./delivery/ApplicationFile";
import AreaCoverage from "./delivery/AreaCoverage";
import { AREAS, TRANSPORTS } from "./delivery/areas";
import DeliveryHero from "./delivery/DeliveryHero";
import FigureCards, { type FigureCard } from "./delivery/FigureCards";
import RiderCard from "./delivery/RiderCard";
import { useAdminStats } from "./lib/AdminStats";
import { findRiders, RIDER_STATE, riderState, SORTS, type RiderState } from "./lib/deliveryPage";
import { plural } from "./lib/format";
import { Pick } from "./orders/OrderFilters";
import ui from "../../components/admin/ui.module.css";
import list from "./orders/orders.module.css";
import styles from "./delivery/people.module.css";

/** Cards shown at first, and added by "Show more". */
const STEP = 12;
const LOOK: Record<RiderState, CardLook> = {
  free: { tone: "green", icon: CircleCheckBigIcon, note: "Can take an order" }, carrying: { tone: "blue", icon: BikeIcon, note: "Have orders with them" },
  cash: { tone: "amber", icon: WalletIcon, note: "Before new orders" }, invited: { tone: "plain", icon: HourglassIcon, note: "Approved, no account yet" }, suspended: { tone: "red", icon: BanIcon, note: "Can't sign in" },
};
type CardLook = Omit<FigureCard, "label" | "value" | "to" | "open">;

export default function AdminDeliveryPartners() {
  const [params, setParams] = useSearchParams();
  const partners = useResource("admin-partners", () => deliveryAdminApi.partners());
  const overview = useResource("delivery-overview", deliveryAdminApi.overview);
  const stats = useAdminStats();
  const { admin } = useAdminAuth();
  const [viewing, setViewing] = useState<string | null>(null);
  const [changing, setChanging] = useState<PartnerRow | null>(null);
  const [shown, setShown] = useState(STEP);

  const reload = () => { partners.reload(); overview.reload(); };
  // Riders approved, suspended or busy with deliveries elsewhere show within seconds.
  useLiveChanges(adminCan(admin, ...DELIVERY_DUTIES) ? adminLive(admin?._id) : null, "deliveries", reload);
  const changed = () => { reload(); stats.refresh("applications"); };

  const get = (key: string) => params.get(key) ?? "";
  const filters = { q: get("q"), state: get("state") in RIDER_STATE ? get("state") : "", area: get("area"), transport: get("transport"), sort: get("sort") };
  const setFilter = (key: string, value: string) => {
    setShown(STEP);
    setParams((current) => { const next = new URLSearchParams(current); if (value) next.set(key, value); else next.delete(key); return next; }, { replace: true });
  };
  const riders = partners.data?.partners, found = riders && findRiders(riders, filters);
  const filtered = !!(filters.q || filters.state || filters.area || filters.transport);

  // Each card shows its riders; the open one shows everyone again.
  const cards = riders ? (Object.keys(RIDER_STATE) as RiderState[]).map((state): FigureCard => {
    const next = new URLSearchParams(params), open = filters.state === state;
    if (open) next.delete("state"); else next.set("state", state);
    return { ...LOOK[state], label: RIDER_STATE[state], value: riders.filter((rider) => riderState(rider) === state).length, to: `/admin/delivery/partners?${next}`, open };
  }) : null;
  const applications = <Link to="/admin/delivery/applications" className={`${ui.button} ${ui.primary}`}><ClipboardCheckIcon aria-hidden="true" /> {stats.pendingApplications ? `Review ${plural(stats.pendingApplications, "application")}` : "Applications"}</Link>;

  return (
    <>
      <DeliveryHero icon={UsersRoundIcon} title="Delivery Partners" text="The riders behind every delivery: who is free, who is on the road, and how well it goes." action={applications} />
      {(riders || partners.loading) && <FigureCards label="Riders by what they are doing" cards={cards} slots={5} />}
      <div className={styles.roster}>
        <section aria-label="Delivery partners">
          <div className={`${list.filters} ${styles.bar}`}>
            <SearchInput label="Search partners" placeholder="Search by name, phone, email or town" value={filters.q} onChange={(value) => setFilter("q", value)} />
            <Pick plain icon={MapPinIcon} name="Area" value={filters.area} options={AREAS} onChange={(value) => setFilter("area", value)} />
            <Pick plain icon={TruckIcon} name="Transport" value={filters.transport} options={TRANSPORTS} onChange={(value) => setFilter("transport", value)} />
            <Pick icon={ArrowUpDownIcon} name="Sort" value={filters.sort} options={SORTS} onChange={(value) => setFilter("sort", value)} />
            {filtered && <button type="button" className={list.clear} onClick={() => { setShown(STEP); setParams(filters.sort ? { sort: filters.sort } : {}); }}><RotateCcwIcon aria-hidden="true" /> Show everyone</button>}
          </div>
          {partners.error && !riders ? <ErrorState message={partners.error} onRetry={partners.reload} />
            : !found ? <ul className={styles.riders} aria-busy="true">{Array.from({ length: 6 }, (_, index) => <li key={index} className={styles.riderLoading} />)}</ul>
            : !found.length ? <EmptyState icon={UsersRoundIcon} title={filtered ? "No rider matches" : "No delivery partners yet"} text={filtered ? "Try another search, or show everyone." : "Approve an application to add your first rider."} action={filtered ? undefined : applications} />
            : <><ul className={styles.riders}>{found.slice(0, shown).map((rider) => (
              <RiderCard key={rider._id} rider={rider} canChange={adminCan(admin, "delivery:write")} canMoney={adminCan(admin, "finance:read", "finance:write")} onView={() => setViewing(rider._id)} onChange={() => setChanging(rider)} />))}</ul>
              <p className={styles.count} role="status">Showing {Math.min(shown, found.length)} of {plural(found.length, "rider")}
                {found.length > shown && <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setShown(shown + STEP)}>Show more</button>}</p></>}
        </section>
        {overview.data && <AreaCoverage areas={overview.data.overview.areas} chosen={filters.area} onChoose={(region) => setFilter("area", region)} />}
      </div>

      {viewing && <ApplicationFile id={viewing} onClose={() => setViewing(null)} onChanged={changed} />}
      {changing && <ReviewDialog partner={changing} action={changing.applicationStatus === "Approved" ? "Suspended" : "Approved"} onClose={() => setChanging(null)} onDone={() => { setChanging(null); changed(); }} />}
    </>
  );
}
