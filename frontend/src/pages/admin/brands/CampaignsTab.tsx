/**
 * The Campaigns tab of Admin → Brand Adverts: every campaign with its picture, days, price and state. Opening one shows
 * it in full with its next steps (CampaignDialog.tsx). Module: pages/admin/brands.
 * Props: settings (the packages), campaigns (newest first), brands, onChanged. The filter is kept in the address (?show=submitted, which the
 * sidebar badge and the "needs your approval" notice open).
 */
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ImageIcon, PlusIcon } from "lucide-react";
import Badge from "../../../components/admin/Badge";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import { Segmented, Toolbar } from "../../../components/admin/Filters";
import Panel from "../../../components/admin/Panel";
import ui from "../../../components/admin/ui.module.css";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { CAMPAIGN_STATE, placeName, type Brand, type BrandSettings, type Campaign, type CampaignState } from "../../../frontApisRoute/brands";
import { sizedImage } from "../../../utils/links";
import { campaignDays } from "../lib/brandDays";
import { money, number, plural } from "../lib/format";
import CampaignDialog from "./CampaignDialog";
import CampaignForm from "./CampaignForm";
import styles from "./brands.module.css";

type Show = "" | "submitted" | "awaiting-payment" | "running" | "scheduled" | "over";
// Hard spaces: on a phone the row scrolls sideways instead of breaking a name over two lines.
const SHOW: { value: Show; label: string }[] = [
  { value: "", label: "All" }, { value: "submitted", label: "To\u00a0approve" }, { value: "awaiting-payment", label: "To\u00a0be\u00a0paid" },
  { value: "scheduled", label: "Scheduled" }, { value: "running", label: "Running" }, { value: "over", label: "Ended\u00a0or\u00a0cancelled" },
];
const OVER: CampaignState[] = ["ended", "cancelled"], UNPAID: CampaignState[] = ["awaiting-payment", "unpaid"];

export default function CampaignsTab({ settings, campaigns, brands, onChanged }: { settings: BrandSettings; campaigns: Campaign[]; brands: Brand[]; onChanged: () => void }) {
  const superAdmin = useAdminAuth().admin?.platformRole === "super-admin";
  const [params, setParams] = useSearchParams();
  const show = SHOW.find((entry) => entry.value === params.get("show"))?.value ?? "";
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<Campaign | "new" | null>(null);
  const rows = campaigns.filter((row) => !show || (show === "over" ? OVER.includes(row.state) : show === "awaiting-payment" ? UNPAID.includes(row.state) : row.state === show));
  const opened = campaigns.find((row) => row._id === open);
  const canAdd = brands.some((brand) => brand.status === "active");
  const columns: Column<Campaign>[] = [
    { key: "campaign", header: "Campaign", primary: true, render: (row) => <div className={styles.advert}>
      {row.wideImage ? <img src={sizedImage(row.wideImage, 210)} alt="" className={styles.thumb} loading="lazy" /> : <span className={styles.thumb} />}
      <div className={ui.cellStack}><span className={ui.cellPrimary}>{row.name}</span><span className={ui.cellSecondary}>{row.brand.name}</span></div>
    </div> },
    { key: "places", header: "Where", optional: true, render: (row) => <span className={ui.cellSecondary}>{row.places.map(placeName).join(", ")}</span> },
    { key: "days", header: "Runs", render: (row) => <span className={ui.cellSecondary}>{campaignDays(row)}</span> },
    { key: "price", header: "Price", align: "right", render: (row) => <div className={ui.cellStack}><strong className={ui.num}>{money(row.price)}</strong><span className={ui.cellSecondary}>{row.payment ? "Paid" : "Not paid"}</span></div> },
    { key: "seen", header: "Seen", align: "right", optional: true, render: (row) => row.views ? <div className={ui.cellStack}><strong className={ui.num}>{number(row.views)}</strong><span className={ui.cellSecondary}>{plural(row.clicks, "click")}</span></div> : <span className={ui.cellSecondary}>None yet</span> },
    { key: "state", header: "Status", render: (row) => <Badge tone={CAMPAIGN_STATE[row.state].tone}>{CAMPAIGN_STATE[row.state].label}</Badge> },
    { key: "actions", header: "", align: "right", render: (row) => <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} aria-label={`Open ${row.name}`} onClick={() => setOpen(row._id)}>Open</button> },
  ];
  return (
    <Panel flush title="Campaigns" description="Approved requests appear here by themselves. Use New campaign only for an advert agreed another way."
      actions={<button type="button" className={`${ui.button} ${ui.primary}`} disabled={!canAdd} title={canAdd ? undefined : "Add a brand first"} onClick={() => setForm("new")}><PlusIcon aria-hidden="true" /> New campaign</button>}>
      <Toolbar><Segmented label="Show" value={show} onChange={(next) => setParams(next ? { show: next } : {}, { replace: true })} options={SHOW} /></Toolbar>
      <DataTable label="Campaigns" columns={columns} rows={rows} rowKey={(row) => row._id}
        empty={{ icon: ImageIcon, title: show ? "No campaigns here" : "No campaigns yet", text: show ? undefined : canAdd ? "Create the first one with New campaign." : "Add a brand on the Brands tab first." }} />
      {opened && !form && <CampaignDialog campaign={opened} superAdmin={superAdmin} onClose={() => setOpen(null)} onChanged={onChanged} onEdit={() => setForm(opened)} />}
      {form && <CampaignForm settings={settings} campaign={form === "new" ? null : form} brands={brands} onClose={() => { setForm(null); setOpen(null); }} onSaved={onChanged} />}
    </Panel>
  );
}
