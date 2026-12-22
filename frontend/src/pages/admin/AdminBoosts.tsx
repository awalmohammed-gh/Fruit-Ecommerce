/**
 * Admin "Boosts" page (/admin/marketplace/boosts, 2026-12-22): sellers' paid Product Boosts (Sponsored Products).
 * Module: pages/admin (Marketing). Opens with marketplace:manage.
 * - Everyone here: the latest 100 boosts by status, and stopping a running one with a reason the seller reads (any
 *   refund is decided by hand, in the finance pages or the Paystack dashboard).
 * - The Super Admin only: switching boosts on or off, the packages (name, days, price, on sale or not) and how many
 *   boosts one seller may have at a time. Prices are only ever set here; sellers can't change them.
 * API: frontApisRoute/boosts.ts. The server checks the Super Admin and every value again.
 */
import { useState } from "react";
import { MegaphoneIcon, PlusIcon, Trash2Icon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Badge from "../../components/admin/Badge";
import FormDialog, { TextField } from "../../components/admin/FormDialog";
import { Segmented, Toolbar } from "../../components/admin/Filters";
import { ErrorState, LoadingState, Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { BOOST_STATUS, boostsApi, type BoostPackage, type BoostSettings, type BoostStatus, type ProductBoost } from "../../frontApisRoute/boosts";
import { useResource } from "../../hooks/useResource";
import { useSubmit } from "../../hooks/useSubmit";
import { date, money, plural } from "./lib/format";

type Filter = BoostStatus | "";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "", label: "All" }, { value: "active", label: "Running" }, { value: "awaiting-payment", label: "Waiting for payment" },
  { value: "problem", label: "Payment to check" }, { value: "ended", label: "Ended" }, { value: "stopped", label: "Stopped" }, { value: "failed", label: "Failed" },
];
type Draft = { _id?: string; name: string; days: string; price: string; active: boolean };
const toDraft = (entry: BoostPackage): Draft => ({ _id: entry._id, name: entry.name, days: String(entry.days), price: String(entry.price), active: entry.active !== false });

/** The Super Admin's form: on or off, the limit per seller and the packages, all in view. */
function SettingsForm({ saved, onSaved }: { saved: BoostSettings; onSaved: () => void }) {
  const [enabled, setEnabled] = useState(saved.enabled);
  const [max, setMax] = useState(String(saved.maxPerSeller));
  const [drafts, setDrafts] = useState<Draft[]>(saved.packages.map(toDraft));
  const { busy, error, submit } = useSubmit("Unable to save the boost packages");
  const change = (index: number, patch: Partial<Draft>) => setDrafts((list) => list.map((entry, at) => (at === index ? { ...entry, ...patch } : entry)));
  const save = () => submit(() => boostsApi.saveSettings({
    enabled, maxPerSeller: Number(max),
    packages: drafts.map((entry) => ({ ...(entry._id && { _id: entry._id }), name: entry.name.trim(), days: Number(entry.days), price: Number(entry.price), active: entry.active })),
  }), onSaved);
  return (
    <Panel title="Packages and prices" description="Only you, the Super Admin, can change these. A boost keeps the price it was bought with.">
      <div className={ui.cellStack} style={{ gap: 14 }}>
        <label className={ui.switchRow}>
          <span className={ui.cellStack}><span className={ui.cellPrimary}>Sellers can buy boosts</span><span className={ui.cellSecondary}>Off: nobody can buy one. Boosts already running keep running.</span></span>
          <input type="checkbox" role="switch" className={ui.switch} checked={enabled} disabled={busy} onChange={(event) => setEnabled(event.target.checked)} />
        </label>
        <label className={ui.field} style={{ maxWidth: 320 }}>
          <span className={ui.label}>Boosts one seller may have at a time</span>
          <input type="number" className={ui.input} min={1} max={20} step={1} value={max} disabled={busy} onChange={(event) => setMax(event.target.value)} />
          <span className={ui.hint}>Running or waiting for payment. From 1 to 20.</span>
        </label>
        <div className={ui.cellStack} style={{ gap: 10 }}>
          <span className={ui.label}>Packages (at most 8). Days: 1 to 60. Price: GH₵1 or more.</span>
          {drafts.map((entry, index) => (
            <div key={entry._id ?? `new-${index}`} className={ui.formGrid} style={{ alignItems: "end" }}>
              <label className={ui.field}><span className={ui.label}>Name</span><input className={ui.input} value={entry.name} maxLength={40} disabled={busy} placeholder="e.g. One week" onChange={(event) => change(index, { name: event.target.value })} /></label>
              <label className={ui.field}><span className={ui.label}>Days</span><input type="number" className={ui.input} min={1} max={60} step={1} value={entry.days} disabled={busy} onChange={(event) => change(index, { days: event.target.value })} /></label>
              <label className={ui.field}><span className={ui.label}>Price (GH₵)</span><input type="number" className={ui.input} min={1} step={0.01} value={entry.price} disabled={busy} onChange={(event) => change(index, { price: event.target.value })} /></label>
              <label className={ui.switchRow}><span className={ui.cellSecondary}>On sale</span><input type="checkbox" role="switch" className={ui.switch} checked={entry.active} disabled={busy} onChange={(event) => change(index, { active: event.target.checked })} /></label>
              <button type="button" className={`${ui.button} ${ui.ghost}`} disabled={busy} onClick={() => setDrafts((list) => list.filter((_, at) => at !== index))}><Trash2Icon size={16} aria-hidden /> Remove</button>
            </div>
          ))}
          {drafts.length < 8 && <button type="button" className={`${ui.button} ${ui.secondary}`} style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => setDrafts((list) => [...list, { name: "", days: "7", price: "", active: true }])}><PlusIcon size={16} aria-hidden /> Add a package</button>}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <button type="button" className={`${ui.button} ${ui.primary}`} style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => { void save(); }}>{busy ? "Saving…" : "Save packages"}</button>
      </div>
    </Panel>
  );
}

function StopDialog({ boost, onClose, onDone }: { boost: ProductBoost; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const { busy, error, submit } = useSubmit("Unable to stop this boost");
  return (
    <FormDialog danger title={`Stop the boost of ${boost.productName}?`} submitLabel="Stop boost" busy={busy} error={error} disabled={reason.trim().length < 5} onClose={onClose}
      description="It disappears from Sponsored Products at once and can't be started again. The seller reads your reason. If they should get money back, arrange it separately."
      onSubmit={() => { void submit(() => boostsApi.stop(boost._id, reason.trim()), () => { onDone(); onClose(); }); }}>
      <TextField label="Reason (the seller reads this)" value={reason} onChange={setReason} max={300} lines={3} disabled={busy} hint="5 to 300 characters, e.g. The photo shows a different product." />
    </FormDialog>
  );
}

export default function AdminBoosts() {
  const { admin } = useAdminAuth();
  const superAdmin = admin?.platformRole === "super-admin";
  const [filter, setFilter] = useState<Filter>("");
  const [stopping, setStopping] = useState<ProductBoost | null>(null);
  const { data, error, reload } = useResource(`admin-boosts:${filter}`, () => boostsApi.adminList(filter));
  if (!data) return error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading boosts" />;
  const { settings } = data;
  const seller = (boost: ProductBoost) => (typeof boost.vendorId === "object" ? boost.vendorId.name : "");
  const columns: Column<ProductBoost>[] = [
    { key: "product", header: "Product", primary: true, render: (boost) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{boost.productName}</span><span className={ui.cellSecondary}>{seller(boost)}</span></div> },
    { key: "package", header: "Package", render: (boost) => <div className={ui.cellStack}><span>{boost.package.name}</span><span className={ui.cellSecondary}>{plural(boost.package.days, "day")}</span></div> },
    { key: "price", header: "Paid", align: "right", render: (boost) => <strong className={ui.num}>{money(boost.package.price)}</strong> },
    { key: "status", header: "Status", render: (boost) => <Badge tone={BOOST_STATUS[boost.status].tone}>{BOOST_STATUS[boost.status].label}</Badge> },
    { key: "shown", header: "Shown", render: (boost) => boost.startsAt && boost.endsAt ? `${date(boost.startsAt)} to ${date(boost.endsAt)}` : "–" },
    { key: "payment", header: "Payment", render: (boost) => <div className={ui.cellStack}>
      <span>{boost.payment.method === "earnings" ? "From earnings" : `Mobile money ${boost.payment.phone ?? ""}`}</span>
      {boost.payment.reference && <span className={`${ui.cellSecondary} ${ui.mono}`}>{boost.payment.reference}</span>}
    </div> },
    { key: "note", header: "Note", render: (boost) => boost.note ? <span className={ui.cellSecondary}>{boost.note}</span> : "–" },
    { key: "actions", header: "", render: (boost) => boost.status === "active" && <button type="button" className={`${ui.button} ${ui.dangerOutline} ${ui.small}`} onClick={() => setStopping(boost)}>Stop</button> },
  ];
  return (
    <div className={ui.cellStack} style={{ gap: 20 }}>
      <PageHeader title="Boosts" description="Sellers pay to show a product in Sponsored Products on the home page. Only paid, running boosts are shown, marked Sponsored." />
      {!settings.enabled && <Notice tone="info">Boosts are off: sellers can't buy them.{superAdmin ? " Add packages below and switch them on." : " The Super Admin switches them on."}</Notice>}
      {!data.payWith.momo && <Notice tone="info">Mobile money isn't set up on the server, so sellers can only pay from their earnings.</Notice>}
      {superAdmin ? <SettingsForm key={settings.updatedAt ?? "new"} saved={settings} onSaved={reload} /> : <Panel title="Packages and prices" description="Set by the Super Admin.">
        <p className={ui.hint} style={{ margin: 0 }}>{settings.packages.length ? settings.packages.map((entry) => `${entry.name}: ${plural(entry.days, "day")}, ${money(entry.price)}${entry.active === false ? " (not on sale)" : ""}`).join(" · ") : "No packages yet."} At most {plural(settings.maxPerSeller, "boost")} per seller.</p>
      </Panel>}
      <Panel flush title="Boosts" description="The latest 100, newest first.">
        <Toolbar><Segmented label="Show" value={filter} onChange={setFilter} options={FILTERS} /></Toolbar>
        <DataTable label="Boosts" columns={columns} rows={data.boosts} rowKey={(boost) => boost._id} empty={{ icon: MegaphoneIcon, title: "No boosts here" }} />
      </Panel>
      {stopping && <StopDialog boost={stopping} onClose={() => setStopping(null)} onDone={reload} />}
    </div>
  );
}
