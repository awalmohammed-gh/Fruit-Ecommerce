/**
 * Delivery fee and rates (/admin/delivery/rates). Module: admin, delivery management.
 *
 * DeliveryFeePanel (first on the page) switches the delivery fee on or off for the whole country and sets the standard
 * fee and the free-delivery level. The table below it is for routes with their own price: what GreenFarm charges to
 * deliver one seller's order from the seller's pickup region (GreenFarm's own orders leave from its store region) to
 * the customer's region. A route without a rate costs the standard fee, and
 * a route switched off can't be ordered to at checkout. Delivery is free over the free-delivery level either way.
 *
 * Props: none. State: the region search, the rate being added or edited. Hooks: useResource (the list),
 * useAdminAuth (whether this staff member may change rates; the server checks delivery:write again).
 * API calls: GET and PUT /api/admin/delivery/rates (frontApisRoute/deliveryRates.ts); the panel saves the settings.
 * Loading, error with Retry, and empty states come from DataTable. Each change is recorded on the server with who
 * made it; the edit dialog shows the recent history. Not reusable: one page.
 */
import { useState, type FormEvent } from "react";
import { LoaderCircleIcon, MapPinnedIcon, PencilIcon, PlusIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Modal from "../../components/admin/Modal";
import Badge from "../../components/admin/Badge";
import { Notice } from "../../components/admin/States";
import { SearchInput, Toolbar } from "../../components/admin/Filters";
import toast, { errorMessage } from "../../components/toast/toast";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import { deliveryRatesApi, type DeliveryRate } from "../../frontApisRoute/deliveryRates";
import { useResource } from "../../hooks/useResource";
import DeliveryFeePanel from "./components/DeliveryFeePanel";
import { date, money, number } from "./lib/format";
import ui from "../../components/admin/ui.module.css";
import styles from "./pages.module.css";

/** The route being added (no rate yet) or edited. */
type Editing = { rate: DeliveryRate | null };

export default function AdminDeliveryRates() {
  const { admin } = useAdminAuth();
  const canWrite = adminCan(admin, "delivery:write");
  const list = useResource("admin-delivery-rates", () => deliveryRatesApi.list());
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Editing | null>(null);
  const rates = list.data?.rates ?? [];
  const defaults = list.data?.defaults;
  const settings = list.data?.settings;
  const term = search.trim().toLowerCase();
  const rows = list.data ? rates.filter((rate) => !term || `${rate.fromRegion} ${rate.toRegion}`.toLowerCase().includes(term)) : null;

  const columns: Column<DeliveryRate>[] = [
    { key: "route", header: "Route", primary: true, render: (rate) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{rate.fromRegion} → {rate.toRegion}</span><span className={ui.cellSecondary}>Pickup region to delivery region</span></div> },
    { key: "fee", header: "Fee", align: "right", render: (rate) => <strong className={ui.num}>{money(rate.fee)}</strong> },
    { key: "status", header: "Status", render: (rate) => <Badge tone={rate.active ? "success" : "danger"}>{rate.active ? "Delivered" : "Not delivered"}</Badge> },
    { key: "changed", header: "Last change", render: (rate) => <div className={ui.cellStack}><span>{date(rate.updatedAt)}</span><span className={ui.cellSecondary}>{rate.updatedBy}</span></div> },
    { key: "actions", header: "", align: "right", render: (rate) => canWrite
      ? <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => setEditing({ rate })} aria-label={`Edit ${rate.fromRegion} to ${rate.toRegion}`}><PencilIcon aria-hidden="true" /> Edit</button>
      : null },
  ];

  return (
    <>
      <PageHeader title="Delivery fee"
        description={defaults
          ? `What customers pay to have an order delivered, anywhere in Ghana. GreenFarm's own orders leave from ${defaults.storeRegion}.`
          : "What customers pay to have an order delivered, anywhere in Ghana."}
        count={list.data ? `${number(rates.length)} ${rates.length === 1 ? "route" : "routes"}` : undefined}
        actions={canWrite && list.data ? <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setEditing({ rate: null })}><PlusIcon aria-hidden="true" /> Add rate</button> : undefined} />
      {!canWrite && list.data && <Notice tone="info">You can view delivery rates. Changing them needs the delivery management permission.</Notice>}
      {settings && <DeliveryFeePanel key={settings.updatedAt ?? "default"} settings={settings} canWrite={canWrite} onSaved={list.reload} />}
      {settings && !settings.feeEnabled && rates.length > 0 && <Notice tone="info">The delivery fee is off, so the rates below aren't charged. A route marked "Not delivered" still can't be ordered to.</Notice>}
      <Panel flush id="delivery-routes" title="Rates by route" description={settings ? `From the seller's pickup region to the customer's region. Routes without a rate use the standard fee of ${money(settings.deliveryFee)} for each product.` : "From the seller's pickup region to the customer's region."}>
        <Toolbar><SearchInput label="Search routes" placeholder="Region name" value={search} onChange={setSearch} /></Toolbar>
        <DataTable label="Delivery rates" columns={columns} rows={rows} rowKey={(rate) => rate._id}
          loading={list.loading} error={list.error} onRetry={list.reload}
          empty={term ? { icon: MapPinnedIcon, title: "No routes match", text: "Try another region." }
            : { icon: MapPinnedIcon, title: "No delivery rates yet", text: defaults ? `Every route in Ghana uses the standard fee of ${money(defaults.deliveryFee)} until you add a rate.` : undefined }} />
      </Panel>
      {editing && list.data && <RateDialog rate={editing.rate} regions={list.data.regions} existing={rates}
        defaultRegion={list.data.defaults.storeRegion} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
    </>
  );
}

interface RateDialogProps {
  rate: DeliveryRate | null; regions: string[]; existing: DeliveryRate[]; defaultRegion: string;
  onClose: () => void; onSaved: () => void;
}

/**
 * Adds a route's rate, or changes one: the fee and whether GreenFarm delivers it. The regions of an existing rate are
 * fixed. Choosing a route that already has a rate edits that rate. State: the form, saving and the error.
 */
function RateDialog({ rate, regions, existing, defaultRegion, onClose, onSaved }: RateDialogProps) {
  const [fromRegion, setFromRegion] = useState(rate?.fromRegion ?? defaultRegion);
  const [toRegion, setToRegion] = useState(rate?.toRegion ?? defaultRegion);
  const [fee, setFee] = useState(rate ? String(rate.fee) : "");
  const [active, setActive] = useState(rate?.active ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const current = rate ?? existing.find((entry) => entry.fromRegion === fromRegion && entry.toRegion === toRegion) ?? null;
  const amount = Number(fee);
  const valid = fee.trim() !== "" && Number.isFinite(amount) && amount >= 0 && amount <= 1000 && Math.round(amount * 100) / 100 === amount;
  const unchanged = !!current && current.fee === amount && current.active === active;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await deliveryRatesApi.save({ fromRegion, toRegion, fee: amount, active });
      toast.success(`${result.message}: ${fromRegion} → ${toRegion}`);
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save this delivery rate"));
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} busy={saving} title={rate ? "Edit delivery rate" : "Add delivery rate"}
      description="Each different product in an order on this route costs this much to deliver. Checkout shows it to the customer before they order."
      footer={<>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" form="rate-form" className={`${ui.button} ${ui.primary}`} disabled={!valid || saving || unchanged}>
          {saving && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} Save rate
        </button>
      </>}>
      <form id="rate-form" onSubmit={save} className={styles.stack16}>
        <div className={ui.formGrid}>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="rate-from">Pickup region</label>
            <select id="rate-from" className={ui.select} value={fromRegion} disabled={!!rate} onChange={(event) => setFromRegion(event.target.value)}>
              {regions.map((region) => <option key={region}>{region}</option>)}
            </select>
          </div>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="rate-to">Delivery region</label>
            <select id="rate-to" className={ui.select} value={toRegion} disabled={!!rate} onChange={(event) => setToRegion(event.target.value)}>
              {regions.map((region) => <option key={region}>{region}</option>)}
            </select>
          </div>
        </div>
        {!rate && current && <Notice tone="info">This route already costs {money(current.fee)}. Saving changes that rate.</Notice>}
        <div className={ui.field}>
          <label className={ui.label} htmlFor="rate-fee">Delivery fee for each product (GH₵)</label>
          <input id="rate-fee" className={`${ui.input} ${ui.num}`} type="number" min={0} max={1000} step={0.01} inputMode="decimal" value={fee} onChange={(event) => setFee(event.target.value)} autoFocus={!rate} aria-describedby="rate-fee-hint" />
          <span id="rate-fee-hint" className={ui.hint}>From 0 to 1,000 cedis, with up to two decimals.</span>
        </div>
        <label className={ui.switchRow}>
          <span className={ui.cellStack}><span className={ui.cellPrimary}>GreenFarm delivers this route</span><span className={ui.cellSecondary}>Off: customers on this route can't place orders from sellers in the pickup region.</span></span>
          <input type="checkbox" role="switch" className={ui.switch} checked={active} onChange={(event) => setActive(event.target.checked)} />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        {current && current.history.length > 0 && <div className={ui.field}>
          <span className={ui.label}>Recent changes</span>
          <ul className={ui.cellStack}>{current.history.slice(0, 5).map((change) => <li key={change.at} className={ui.cellSecondary}>{date(change.at, true)}: {money(change.fee)}, {change.active ? "delivered" : "not delivered"} ({change.by})</li>)}</ul>
        </div>}
      </form>
    </Modal>
  );
}
