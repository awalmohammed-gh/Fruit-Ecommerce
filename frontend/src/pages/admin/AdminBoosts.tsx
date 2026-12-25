/**
 * Admin "Boosts" page (/admin/marketplace/boosts): sellers' paid adverts: Product Boosts (Sponsored Products) and Official
 * Store adverts (the "<Store> Official Store" row on the home page). Module: pages/admin (Marketing). Opens with
 * marketplace:manage. Redesigned 2026-12-23: this file loads the lists and lays the page out; the sections are in boosts/.
 * - Everyone here: the figures except the money, the packages to read, the adverts, and stopping a running one.
 * - The Super Admin only: the money from boosts, the settings, the packages and their prices, the flyer on sellers' dashboards, and deleting adverts or bringing them back.
 *
 * API: GET /admin/marketplace/boosts through boostsApi.adminList: all adverts, the deleted ones for the Super Admin
 * (their payments count as money from boosts too), and the ones of another filter when it is chosen. The server checks the Super Admin and every value again.
 */
import { useState } from "react";
import { MegaphoneIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import { ErrorState, LoadingState, Notice } from "../../components/admin/States";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { boostsApi, type BoostPackage } from "../../frontApisRoute/boosts";
import { useResource } from "../../hooks/useResource";
import BoostCampaigns, { type AdvertFilter } from "./boosts/BoostCampaigns";
import BoostPackages from "./boosts/BoostPackages";
import FlyerSettings from "./boosts/FlyerSettings";
import BoostStats from "./boosts/BoostStats";
import PlatformSettings from "./boosts/PlatformSettings";
import { useBoostSettings } from "./boosts/useBoostSettings";
import { boostStats } from "./lib/boostStats";
import styles from "./boosts/boosts.module.css";

/** loadedAt: "running" and "ending soon" are counted at this moment. */
const loadAdverts = async (filter: AdvertFilter) => ({ ...(await boostsApi.adminList(filter)), loadedAt: Date.now() });

export default function AdminBoosts() {
  const { admin } = useAdminAuth();
  const superAdmin = admin?.platformRole === "super-admin";
  const [filter, setFilter] = useState<AdvertFilter>("");
  const all = useResource("admin-boosts", () => loadAdverts(""));
  const deleted = useResource(superAdmin ? "admin-boosts:deleted" : null, () => loadAdverts("deleted"));
  const hasOwnList = filter !== "" && filter !== "deleted";
  // The filter is the scope, so one filter's adverts never show under another's name.
  const filtered = useResource(hasOwnList ? `admin-boosts:${filter}` : null, () => loadAdverts(filter), filter);
  const shown = filter === "" ? all : filter === "deleted" ? deleted : filtered;
  const saver = useBoostSettings(all.data?.settings, (settings) => all.update((data) => ({ ...data, settings })), all.reload);

  const waitsForDeleted = superAdmin && !deleted.data && !deleted.error;
  if (!all.data && all.error) return <ErrorState message={all.error} onRetry={all.reload} />;
  if (!all.data || waitsForDeleted) return <LoadingState label="Loading boosts" />;
  const { settings, sold, onHome, payWith, boosts, loadedAt, flyer } = all.data;
  const onSale = (packages: BoostPackage[] | undefined) => settings.enabled && !!packages?.some((entry) => entry.active !== false);
  const reloadAll = () => { all.reload(); deleted.reload(); filtered.reload(); };
  const chooseFilter = (next: AdvertFilter) => {
    setFilter(next);
    // These two are already loaded: show them at once and refresh them.
    if (next === "") all.reload();
    if (next === "deleted") deleted.reload();
  };

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <span className={`${styles.tile} ${styles.tileLarge}`} aria-hidden="true"><MegaphoneIcon /></span>
        <PageHeader title="Boosts" description="Sellers pay to show a product or their whole store to more shoppers, in the places each package includes. Only paid, running adverts are shown, marked Sponsored." />
      </div>
      {!settings.enabled && <Notice tone="info">Boosts are off: sellers can't buy them.{superAdmin ? " Add packages below and switch them on." : " The Super Admin switches them on."}</Notice>}
      {(["product", "store"] as const).filter((kind) => !onHome[kind]).map((kind) => (
        <Notice key={kind} tone="info">The {kind === "store" ? "Official Store" : "Sponsored Products"} row is hidden on the home page, so sellers can't buy {kind === "store" ? "Store" : "Product"} Boost packages that include the home page. Show it again under Settings → Homepage sections.</Notice>
      ))}
      {!payWith.momo && <Notice tone="info">Mobile money isn't set up on the server, so sellers can only pay from their earnings.</Notice>}
      <BoostStats stats={boostStats(boosts, deleted.data?.boosts ?? null, loadedAt)} showRevenue={superAdmin} />
      {/* The key puts the saved limit back in the field when it was changed somewhere else. */}
      {superAdmin && <PlatformSettings key={settings.maxPerSeller} settings={settings} saver={saver} />}
      <BoostPackages settings={settings} sold={sold} onHome={onHome} saver={superAdmin ? saver : null} />
      {superAdmin && flyer && <FlyerSettings flyer={flyer} sellable={{ product: onSale(settings.packages), store: onSale(settings.storePackages) }}
        onSaved={(saved) => all.update((data) => ({ ...data, flyer: saved }))} onStale={all.reload} />}
      <BoostCampaigns adverts={shown.data?.boosts ?? null} loading={shown.loading} error={shown.error} onRetry={shown.reload}
        filter={filter} onFilter={chooseFilter} superAdmin={superAdmin} onChanged={reloadAll} />
    </div>
  );
}
