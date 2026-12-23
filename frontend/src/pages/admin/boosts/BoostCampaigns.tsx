/**
 * BoostCampaigns: the adverts sellers bought, by status, with what can be done with each. Module: pages/admin (Marketing).
 * Parent: AdminBoosts.tsx, which loads the list for the chosen filter.
 * - Everyone here stops a running advert, with a reason the seller reads. Any refund is decided by hand.
 * - The Super Admin deletes adverts that are over, after a question that says what will happen (lib/advertDeletion.ts), and
 *   brings back paid ones from "Deleted".
 * Props: adverts (null while they load), loading, error, onRetry, filter, onFilter, superAdmin, onChanged.
 * State: the advert about to be stopped or deleted. API: boostsApi stop, deleteAdvert and restore.
 */
import { useState } from "react";
import { MegaphoneIcon, MonitorPlayIcon, Trash2Icon } from "lucide-react";
import Badge from "../../../components/admin/Badge";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import FormDialog, { TextField } from "../../../components/admin/FormDialog";
import { ConfirmDialog } from "../../../components/admin/Modal";
import toast, { errorMessage } from "../../../components/toast/toast";
import ui from "../../../components/admin/ui.module.css";
import { advertName, BOOST_STATUS, boostsApi, type BoostStatus, type ProductBoost } from "../../../frontApisRoute/boosts";
import { useSubmit } from "../../../hooks/useSubmit";
import { placeLabel } from "../../../utils/boostPlaces";
import { deletionWords } from "../lib/advertDeletion";
import { date, money, plural } from "../lib/format";
import Pills from "./Pills";
import SectionCard from "./SectionCard";
import styles from "./boosts.module.css";

export type AdvertFilter = BoostStatus | "" | "deleted";
const FILTERS: { value: AdvertFilter; label: string }[] = [
  { value: "", label: "All" }, { value: "active", label: "Running" }, { value: "awaiting-payment", label: "Waiting for payment" },
  { value: "problem", label: "Payment to check" }, { value: "ended", label: "Ended" }, { value: "stopped", label: "Stopped" }, { value: "failed", label: "Failed" },
];
const DELETED: { value: AdvertFilter; label: string } = { value: "deleted", label: "Deleted" };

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

const sellerName = (boost: ProductBoost) => (typeof boost.vendorId === "object" ? boost.vendorId.name : "");
const FACTS: Column<ProductBoost>[] = [
  { key: "advert", header: "Advert", primary: true, render: (boost) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{advertName(boost)}</span><span className={ui.cellSecondary}>{boost.kind === "store" ? "Official Store advert" : "Product Boost"} · {sellerName(boost)}</span></div> },
  { key: "package", header: "Package", optional: true, render: (boost) => <div className={ui.cellStack}><span>{boost.package.name}, {plural(boost.package.days, "day")}</span><span className={ui.cellSecondary}>{placeLabel(boost.kind, boost.package.places)}</span></div> },
  { key: "price", header: "Price", align: "right", render: (boost) => <strong className={ui.num}>{money(boost.package.price)}</strong> },
  { key: "status", header: "Status", render: (boost) => <Badge tone={BOOST_STATUS[boost.status].tone}>{BOOST_STATUS[boost.status].label}</Badge> },
  { key: "shown", header: "Shown", render: (boost) => boost.startsAt && boost.endsAt ? `${date(boost.startsAt)} to ${date(boost.endsAt)}` : "–" },
  { key: "payment", header: "Payment", render: (boost) => <div className={ui.cellStack}>
    <span>{boost.payment.method === "earnings" ? "From earnings" : `Mobile money ${boost.payment.phone ?? ""}`}</span>
    {boost.payment.reference && <span className={`${ui.cellSecondary} ${ui.mono}`}>{boost.payment.reference}</span>}
  </div> },
  { key: "note", header: "Note", optional: true, render: (boost) => boost.note ? <span className={ui.cellSecondary}>{boost.note}</span> : "–" },
];

interface BoostCampaignsProps {
  adverts: ProductBoost[] | null; loading: boolean; error: string | null; onRetry: () => void;
  filter: AdvertFilter; onFilter: (filter: AdvertFilter) => void; superAdmin: boolean; onChanged: () => void;
}

export default function BoostCampaigns({ adverts, loading, error, onRetry, filter, onFilter, superAdmin, onChanged }: BoostCampaignsProps) {
  const [stopping, setStopping] = useState<ProductBoost | null>(null);
  const [deleting, setDeleting] = useState<ProductBoost | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<{ message: string }>) => {
    if (busy) return;
    setBusy(true);
    try {
      toast.success((await action()).message);
      setDeleting(null);
      onChanged();
    } catch (failure) { toast.error(errorMessage(failure, "Unable to change this advert")); } finally { setBusy(false); }
  };
  /** The one thing that can be done with an advert now, if any. */
  const actionFor = (boost: ProductBoost) => {
    if (filter === "deleted") return superAdmin && <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={busy} onClick={() => { void run(() => boostsApi.restore(boost._id)); }}>Bring back</button>;
    if (boost.status === "active" && !boost.deletion) return <button type="button" className={`${ui.button} ${ui.dangerOutline} ${ui.small}`} aria-label={`Stop the advert for ${advertName(boost)}`} onClick={() => setStopping(boost)}>Stop</button>;
    return superAdmin && boost.deletion && <button type="button" className={ui.iconButton} title="Delete" aria-label={`Delete the advert for ${advertName(boost)}`} onClick={() => setDeleting(boost)}><Trash2Icon aria-hidden="true" /></button>;
  };

  return (
    <SectionCard title="Campaigns & adverts" description="Product Boosts and Official Store adverts: the latest 100, newest first." icon={MonitorPlayIcon}>
      <Pills label="Show" value={filter} onChange={onFilter} options={superAdmin ? [...FILTERS, DELETED] : FILTERS} />
      <div className={styles.table}>
        <DataTable label="Boosts" columns={[...FACTS, { key: "actions", header: "", render: actionFor }]} rows={adverts} rowKey={(boost) => boost._id} loading={loading} error={error} onRetry={onRetry} skeletonRows={3}
          empty={filter ? { icon: MegaphoneIcon, title: "No adverts here", text: "Choose All to see every advert." } : { icon: MegaphoneIcon, title: "No boost campaigns yet", text: "When a seller buys a boost, it appears here." }} />
      </div>
      <ConfirmDialog open={!!deleting} title={`Delete the advert for ${deleting ? advertName(deleting) : ""}?`} confirmLabel="Delete advert" busy={busy}
        message={deleting && deletionWords(deleting.deletion ?? null, !["failed", "cancelled"].includes(deleting.status), "seller")}
        onClose={() => setDeleting(null)} onConfirm={() => { if (deleting) void run(() => boostsApi.deleteAdvert(deleting._id)); }} />
      {stopping && <StopDialog boost={stopping} onClose={() => setStopping(null)} onDone={onChanged} />}
    </SectionCard>
  );
}
