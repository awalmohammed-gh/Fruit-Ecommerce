/**
 * Admin "Boosts" page (/admin/marketplace/boosts, 2026-12-22): sellers' paid adverts: Product Boosts (Sponsored
 * Products) and Official Store adverts (the "<Store> Official Store" row on the home page).
 * Module: pages/admin (Marketing). Opens with marketplace:manage.
 * - Everyone here: the latest 100 adverts of both kinds by status, and stopping a running one with a reason the seller reads (any
 *   refund is decided by hand, in the finance pages or the Paystack dashboard).
 * - The Super Admin only: Package Management (BoostPackageManager.tsx): switching boosts on or off, the packages of both
 *   kinds and how many boosts one seller may have at a time. Prices are only ever set there; sellers can't change them.
 * - The Super Admin also deletes adverts that are over, after a question that says what will happen (lib/advertDeletion.ts),
 *   and brings back paid ones from the "Deleted" filter.
 * API: frontApisRoute/boosts.ts. The server checks the Super Admin and every value again.
 */
import { useState } from "react";
import { MegaphoneIcon, Trash2Icon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Badge from "../../components/admin/Badge";
import FormDialog, { TextField } from "../../components/admin/FormDialog";
import { ConfirmDialog } from "../../components/admin/Modal";
import toast, { errorMessage } from "../../components/toast/toast";
import { Segmented, Toolbar } from "../../components/admin/Filters";
import { ErrorState, LoadingState, Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { advertName, BOOST_STATUS, boostsApi, type BoostPackage, type BoostStatus, type ProductBoost } from "../../frontApisRoute/boosts";
import { placeLabel } from "../../utils/boostPlaces";
import { useResource } from "../../hooks/useResource";
import { useSubmit } from "../../hooks/useSubmit";
import BoostPackageManager from "./BoostPackageManager";
import { deletionWords } from "./lib/advertDeletion";
import { date, money, plural } from "./lib/format";

type Filter = BoostStatus | "" | "deleted";
// Hard spaces: on a phone the row scrolls sideways instead of breaking a name over several lines.
const FILTERS: { value: Filter; label: string }[] = [
  { value: "", label: "All" }, { value: "active", label: "Running" }, { value: "awaiting-payment", label: "Waiting\u00a0for\u00a0payment" },
  { value: "problem", label: "Payment\u00a0to\u00a0check" }, { value: "ended", label: "Ended" }, { value: "stopped", label: "Stopped" }, { value: "failed", label: "Failed" },
];
const packageList = (list: BoostPackage[]) => list.length
  ? list.map((entry) => `${entry.name}: ${plural(entry.days, "day")}, ${money(entry.price)}${entry.active === false ? " (not on sale)" : ""}`).join(" · ")
  : "No packages yet.";

function StopDialog({ boost, onClose, onDone }: { boost: ProductBoost; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const { busy, error, submit } = useSubmit("Unable to stop this boost");
  return (
    <FormDialog danger title={`Stop the advert for ${advertName(boost)}?`} submitLabel="Stop advert" busy={busy} error={error} disabled={reason.trim().length < 5} onClose={onClose}
      description="It disappears from the store at once and can't be started again. The seller reads your reason. If they should get money back, arrange it separately."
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
  const [deleting, setDeleting] = useState<ProductBoost | null>(null);
  const [busy, setBusy] = useState(false);
  const { data, error, reload, update } = useResource(`admin-boosts:${filter}`, () => boostsApi.adminList(filter));
  if (!data) return error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading boosts" />;
  const run = async (action: () => Promise<{ message: string }>) => {
    if (busy) return;
    setBusy(true);
    try {
      toast.success((await action()).message);
      setDeleting(null);
      reload();
    } catch (failure) { toast.error(errorMessage(failure, "Unable to change this advert")); } finally { setBusy(false); }
  };
  const { settings } = data;
  const seller = (boost: ProductBoost) => (typeof boost.vendorId === "object" ? boost.vendorId.name : "");
  const columns: Column<ProductBoost>[] = [
    { key: "product", header: "Advert", primary: true, render: (boost) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{advertName(boost)}</span><span className={ui.cellSecondary}>{boost.kind === "store" ? "Official Store advert" : "Product Boost"} · {seller(boost)}</span></div> },
    { key: "package", header: "Package", optional: true, render: (boost) => <div className={ui.cellStack}><span>{boost.package.name}</span><span className={ui.cellSecondary}>{plural(boost.package.days, "day")}</span><span className={ui.cellSecondary}>{placeLabel(boost.kind, boost.package.places)}</span></div> },
    { key: "price", header: "Paid", align: "right", render: (boost) => <strong className={ui.num}>{money(boost.package.price)}</strong> },
    { key: "status", header: "Status", render: (boost) => <Badge tone={BOOST_STATUS[boost.status].tone}>{BOOST_STATUS[boost.status].label}</Badge> },
    { key: "shown", header: "Shown", render: (boost) => boost.startsAt && boost.endsAt ? `${date(boost.startsAt)} to ${date(boost.endsAt)}` : "–" },
    { key: "payment", header: "Payment", render: (boost) => <div className={ui.cellStack}>
      <span>{boost.payment.method === "earnings" ? "From earnings" : `Mobile money ${boost.payment.phone ?? ""}`}</span>
      {boost.payment.reference && <span className={`${ui.cellSecondary} ${ui.mono}`}>{boost.payment.reference}</span>}
    </div> },
    { key: "note", header: "Note", optional: true, render: (boost) => boost.note ? <span className={ui.cellSecondary}>{boost.note}</span> : "–" },
    { key: "actions", header: "", render: (boost) => filter === "deleted" ? superAdmin && <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={busy} onClick={() => { void run(() => boostsApi.restore(boost._id)); }}>Bring back</button>
      : boost.status === "active" && !boost.deletion ? <button type="button" className={`${ui.button} ${ui.dangerOutline} ${ui.small}`} onClick={() => setStopping(boost)}>Stop</button>
      : superAdmin && boost.deletion && <button type="button" className={ui.iconButton} title="Delete" aria-label={`Delete the advert for ${advertName(boost)}`} onClick={() => setDeleting(boost)}><Trash2Icon aria-hidden /></button> },
  ];
  return (
    <div className={ui.cellStack} style={{ gap: 20 }}>
      <PageHeader title="Boosts" description="Sellers pay to show a product or their whole store to more shoppers, in the places each package includes. Only paid, running adverts are shown, marked Sponsored." />
      {!settings.enabled && <Notice tone="info">Boosts are off: sellers can't buy them.{superAdmin ? " Add packages below and switch them on." : " The Super Admin switches them on."}</Notice>}
      {(["product", "store"] as const).filter((kind) => !data.onHome[kind]).map((kind) => (
        <Notice key={kind} tone="info">The {kind === "store" ? "Official Store" : "Sponsored Products"} row is hidden on the home page, so sellers can't buy {kind === "store" ? "Store" : "Product"} Boost packages that include the home page. Show it again under Settings → Homepage Content.</Notice>
      ))}
      {!data.payWith.momo && <Notice tone="info">Mobile money isn't set up on the server, so sellers can only pay from their earnings.</Notice>}
      {superAdmin ? <BoostPackageManager settings={settings} sold={data.sold} onHome={data.onHome} onSaved={(saved) => update((shown) => ({ ...shown, settings: saved }))} onStale={reload} /> : <Panel title="Packages and prices" description="Set by the Super Admin.">
        <p className={ui.hint} style={{ margin: 0 }}>Product Boosts: {packageList(settings.packages)} At most {plural(settings.maxPerSeller, "boost")} per seller.</p>
        <p className={ui.hint} style={{ marginBottom: 0 }}>Official Store adverts: {packageList(settings.storePackages ?? [])} One per seller at a time.</p>
      </Panel>}
      <Panel flush title="Adverts" description="Product Boosts and Official Store adverts: the latest 100, newest first.">
        <Toolbar><Segmented label="Show" value={filter} onChange={setFilter} options={superAdmin ? [...FILTERS, { value: "deleted", label: "Deleted" }] : FILTERS} /></Toolbar>
        <DataTable label="Boosts" columns={columns} rows={data.boosts} rowKey={(boost) => boost._id} empty={{ icon: MegaphoneIcon, title: "No adverts here" }} />
      </Panel>
      <ConfirmDialog open={!!deleting} title={`Delete the advert for ${deleting ? advertName(deleting) : ""}?`} confirmLabel="Delete advert" busy={busy}
        message={deleting && deletionWords(deleting.deletion ?? null, !["failed", "cancelled"].includes(deleting.status), "seller")}
        onClose={() => setDeleting(null)} onConfirm={() => { if (deleting) void run(() => boostsApi.deleteAdvert(deleting._id)); }} />
      {stopping && <StopDialog boost={stopping} onClose={() => setStopping(null)} onDone={reload} />}
    </div>
  );
}
