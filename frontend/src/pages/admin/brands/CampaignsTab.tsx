/**
 * The Campaigns tab of Admin → Brand Advertising: every campaign with its picture, package, places, days, results, price
 * and state. Opening one shows it in full with its next steps (CampaignDialog.tsx). Module: pages/admin/brands.
 * Props: settings (the packages), campaigns (newest first), brands, deleted (the deleted campaigns; only loaded for the
 * Super Admin), now, onChanged (load the lists again).
 * Saving a draft opens it, because sending it for approval comes next.
 * State: the chosen state is kept in the address (?show=submitted, which the sidebar badge and the "needs your approval"
 * notice open); the time, the search and the page stay here. Finding is in lib/campaignList.ts.
 * The Super Admin deletes from here, after a question that says what will happen (lib/advertDeletion.ts), and finds
 * paid campaigns again under Deleted.
 */
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { EyeIcon, PencilIcon, PlusIcon, SearchIcon, Trash2Icon, Undo2Icon } from "lucide-react";
import ActionMenu, { type MenuAction } from "../../../components/admin/ActionMenu";
import { Select } from "../../../components/admin/Filters";
import { ConfirmDialog } from "../../../components/admin/Modal";
import { ErrorState, LoadingState } from "../../../components/admin/States";
import toast, { errorMessage } from "../../../components/toast/toast";
import ui from "../../../components/admin/ui.module.css";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { brandsApi, type Brand, type BrandSettings, type Campaign } from "../../../frontApisRoute/brands";
import type { useResource } from "../../../hooks/useResource";
import Pills from "../boosts/Pills";
import { deletionWords } from "../lib/advertDeletion";
import { findCampaigns, inState, STATE_FILTERS, type StateFilter } from "../lib/campaignList";
import CampaignDialog from "./CampaignDialog";
import CampaignForm from "./CampaignForm";
import CampaignPages from "./CampaignPages";
import CampaignsTable from "./CampaignsTable";
import styles from "./brandPage.module.css";

type Show = "" | StateFilter | "deleted";
type DeletedList = Pick<ReturnType<typeof useResource<{ campaigns: Campaign[] }>>, "data" | "error" | "reload">;
interface CampaignsTabProps { settings: BrandSettings; campaigns: Campaign[]; brands: Brand[]; deleted: DeletedList; now: number; onChanged: () => void }

const PAGE_SIZE = 10;
const ADDED = [{ value: "0", label: "Added any time" }, { value: "7", label: "Added in the last 7 days" }, { value: "30", label: "Added in the last 30 days" }, { value: "90", label: "Added in the last 90 days" }];

export default function CampaignsTab({ settings, campaigns, brands, deleted, now, onChanged }: CampaignsTabProps) {
  const superAdmin = useAdminAuth().admin?.platformRole === "super-admin";
  const [params, setParams] = useSearchParams();
  const [days, setDays] = useState("0");
  const [text, setText] = useState("");
  const [asked, setAsked] = useState(1);
  const [deleting, setDeleting] = useState<Campaign | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<Campaign | "new" | null>(null);

  // The counts on the buttons follow the time and the search, so they always say how many rows a click shows.
  const found = findCampaigns(campaigns, Number(days), text, now);
  const choices: { value: Show; label: string }[] = [
    { value: "", label: `All (${found.length})` },
    ...STATE_FILTERS.map(({ value, label }) => ({ value, label: `${label} (${inState(found, value).length})` })),
    ...(superAdmin ? [{ value: "deleted" as const, label: "Deleted" }] : []),
  ];
  const show = choices.find(({ value }) => value === params.get("show"))?.value ?? "", bin = show === "deleted";
  const listed = bin ? deleted.data?.campaigns ?? [] : campaigns;
  const rows = show === "deleted" ? findCampaigns(listed, Number(days), text, now) : inState(found, show);
  // The page asked for may be gone after a filter or a deletion.
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE)), page = Math.min(asked, pages);
  const opened = listed.find((row) => row._id === open);
  const filtered = !!show || days !== "0" || !!text.trim();

  const run = async (action: () => Promise<{ message: string }>) => {
    if (busy) return;
    setBusy(true);
    try {
      toast.success((await action()).message);
      setDeleting(null);
      setOpen(null);
      onChanged();
    } catch (failure) { toast.error(errorMessage(failure, "Unable to change the campaign")); } finally { setBusy(false); }
  };
  const restore = (row: Campaign) => { void run(() => brandsApi.restoreCampaign(row._id)); };
  /** What can be done from the list; every other step is in the dialog, beside the pictures. */
  const menuOf = (row: Campaign): MenuAction[] => bin ? [{ label: "Bring back", icon: Undo2Icon, onSelect: () => restore(row) }] : [
    ...(row.status === "draft" ? [{ label: "Edit", icon: PencilIcon, onSelect: () => setForm(row) }] : []),
    ...(superAdmin && row.deletion ? [{ label: "Delete", icon: Trash2Icon, danger: true, onSelect: () => setDeleting(row) }] : []),
  ];
  const actions = (row: Campaign) => {
    const menu = menuOf(row);
    return (
      <div className={`${ui.actions} ${styles.actions}`}>
        <button type="button" className={ui.iconButton} title="View campaign" aria-label={`View ${row.name}`} onClick={() => setOpen(row._id)}><EyeIcon aria-hidden="true" /></button>
        {menu.length ? <ActionMenu label={`More for ${row.name}`} actions={menu} /> : <span className={styles.noMenu} />}
      </div>
    );
  };

  return (
    <section className={styles.section} aria-labelledby="campaigns-title">
      <div className={styles.sectionHead}>
        <div><h2 id="campaigns-title">Campaigns</h2><p>Every brand advert, with its days, results and price. Approved requests appear here by themselves. For a company that calls or writes to you, use New campaign.</p></div>
        <Select label="When it was added" value={days} onChange={(next) => { setDays(next); setAsked(1); }} options={ADDED} />
        <button type="button" className={`${ui.button} ${ui.primary}`} title="For a company that contacts you directly" onClick={() => setForm("new")}><PlusIcon aria-hidden="true" /> New campaign</button>
      </div>
      <div className={styles.filters}>
        <Pills label="Show" value={show} options={choices} onChange={(next) => { setParams(next ? { show: next } : {}, { replace: true }); setAsked(1); }} />
        <label className={styles.find}><SearchIcon aria-hidden="true" /><input type="search" className={ui.input} value={text} placeholder="Search campaign or brand" aria-label="Search campaign or brand" onChange={(event) => { setText(event.target.value); setAsked(1); }} /></label>
      </div>
      <div className={styles.tableCard}>
        {bin && !deleted.data ? deleted.error ? <ErrorState message={deleted.error} onRetry={deleted.reload} /> : <LoadingState label="Loading deleted campaigns" />
          : <CampaignsTable actions={actions} rows={rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)}
            empty={{ title: filtered ? "No campaigns here" : "No campaigns yet", text: filtered ? "Try another state, time or name." : "Create the first one with New campaign." }} />}
        <CampaignPages page={page} pages={pages} total={rows.length} size={PAGE_SIZE} onChange={setAsked} />
      </div>
      <p className={styles.hint}>Starting, pausing or ending an advert reaches shoppers within about two minutes. A page that is already open keeps its advert until the shopper moves on.</p>
      <ConfirmDialog open={!!deleting} title={`Delete ${deleting?.name ?? ""}?`} message={deleting && deletionWords(deleting.deletion, !!deleting.payment, "brand", deleting.status === "approved" || deleting.status === "paused")} confirmLabel="Delete campaign" busy={busy}
        onClose={() => setDeleting(null)} onConfirm={() => { if (deleting) void run(() => brandsApi.deleteCampaign(deleting._id)); }} />
      {opened && !form && <CampaignDialog campaign={opened} superAdmin={superAdmin} deleted={bin} onDelete={() => { setOpen(null); setDeleting(opened); }} onRestore={() => restore(opened)} onClose={() => setOpen(null)} onChanged={onChanged} onEdit={() => setForm(opened)} />}
      {form && <CampaignForm settings={settings} campaign={form === "new" ? null : form} brands={brands} onClose={() => { setForm(null); setOpen(null); }} onSaved={(id) => { setForm(null); setOpen(id); onChanged(); }} />}
    </section>
  );
}
