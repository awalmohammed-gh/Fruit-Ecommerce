/**
 * AdminPromotions (/admin/marketplace/promotions): campaigns that gather products sellers already reduced under one banner
 * and page. Feature: marketplace curation. Module: pages/admin; redesigned 2026-12-25 after the owner's picture.
 *
 * Two screens on one address: the list with its figures, search and filters (all in the address), and, with ?campaign=new or
 * a campaign's ID (and &step=), the four-step form. Their parts are in pages/admin/promotions; the rules without React in
 * lib/promotionPage.ts.
 * API: promotionsAdminApi.list here; the form and the questions make their own requests.
 * Security: display only. The server checks marketplace:manage on every call and every product again; nothing here can
 * change a price.
 */
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { EyeIcon, MegaphoneIcon, PlusIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import { EmptyState, ErrorState } from "../../components/admin/States";
import toast, { errorMessage } from "../../components/toast/toast";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import { promotionsAdminApi, type CampaignRow } from "../../frontApisRoute/promotions";
import { useResource } from "../../hooks/useResource";
import { filtersFrom, isFiltered } from "./lib/promotionPage";
import CampaignFilters from "./promotions/CampaignFilters";
import CampaignList from "./promotions/CampaignList";
import CampaignScreen from "./promotions/CampaignScreen";
import CampaignStats from "./promotions/CampaignStats";
import { HowDialog } from "./promotions/HowItWorks";
import IncludesCard from "./promotions/IncludesCard";
import NoCampaigns from "./promotions/NoCampaigns";
import PreviewCard from "./promotions/PreviewCard";
import RemoveDialog from "./promotions/RemoveDialog";
import ui from "../../components/admin/ui.module.css";
import styles from "./promotions/promotions.module.css";

function Campaigns({ onOpen }: { onOpen: (id: string) => void }) {
  const [params, setParams] = useSearchParams();
  const [learning, setLearning] = useState(false);
  const [removing, setRemoving] = useState<CampaignRow | null>(null);
  const filters = filtersFrom(params);
  const list = useResource(`admin-promotions:${JSON.stringify(filters)}`, () => promotionsAdminApi.list(filters));
  const none = list.data && Object.values(list.data.counts).every((count) => !count);

  const setFilter = (key: string, value: string) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== "page") next.delete("page");
    return next;
  }, { replace: key !== "page" });
  const clear = () => setParams(filters.sort ? { sort: filters.sort } : {}, { replace: true });

  return (
    <div className={styles.page}>
      <PageHeader title="Promotions" description="Create and manage marketplace campaigns built on the discounts sellers already set. Prices never change."
        actions={<>
          <a href="/deals" target="_blank" rel="noreferrer" className={`${ui.button} ${ui.secondary}`}><EyeIcon aria-hidden="true" /> View deals page</a>
          <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => onOpen("new")}><PlusIcon aria-hidden="true" /> New campaign</button>
        </>} />
      <CampaignStats counts={list.data?.counts ?? null} status={filters.status} onStatus={(status) => setFilter("status", status)} />
      <CampaignFilters filters={filters} onChange={setFilter} onClear={clear} />
      <div className={styles.columns}>
        {list.error && !list.data ? <section className={styles.card}><ErrorState message={list.error} onRetry={list.reload} /></section>
          : none ? <NoCampaigns onCreate={() => onOpen("new")} onLearn={() => setLearning(true)} />
          : <CampaignList page={list.data} loading={list.loading} filtered={isFiltered(filters)} onOpen={onOpen} onRemove={setRemoving} onPage={(page) => setFilter("page", String(page))} onClear={clear} onLearn={() => setLearning(true)} />}
        <div className={styles.aside}>
          <PreviewCard campaigns={list.data?.campaigns ?? []} />
          <IncludesCard />
        </div>
      </div>
      <HowDialog open={learning} onClose={() => setLearning(false)} onCreate={() => onOpen("new")} />
      <RemoveDialog campaign={removing} onClose={() => setRemoving(null)} onDone={list.reload}
        onFailed={(failure, fallback) => { toast.error(errorMessage(failure, fallback)); list.reload(); }} />
    </div>
  );
}

export default function AdminPromotions() {
  const { admin } = useAdminAuth();
  const [params, setParams] = useSearchParams();
  const open = params.get("campaign");
  if (!adminCan(admin, "marketplace:manage")) {
    return (
      <>
        <PageHeader title="Promotions" description="Marketplace campaigns built on the discounts sellers already set." />
        <EmptyState icon={MegaphoneIcon} title="You can't manage promotions" text="This needs the marketplace permission. Ask a super admin if you need it." />
      </>
    );
  }
  /** Opens a campaign (null: back to the list). The list's filters stay in the address, so it comes back as it was. */
  const show = (campaign: string | null, step?: number) => setParams((current) => {
    const next = new URLSearchParams(current);
    next.delete("step");
    if (campaign) next.set("campaign", campaign); else next.delete("campaign");
    if (step) next.set("step", String(step));
    return next;
  }, { replace: step !== undefined });
  if (!open) return <Campaigns onOpen={(campaign) => show(campaign)} />;
  return <CampaignScreen key={open} id={open} step={params.get("step")} onClose={() => show(null)} onOpen={show} />;
}
