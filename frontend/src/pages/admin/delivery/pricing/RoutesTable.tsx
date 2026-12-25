/**
 * RoutesTable: every route with its own price: search, add, change, remove. Module: pages/admin/delivery/pricing.
 * Props: prices, canWrite, onSaved. State: the search, how many are shown, the route being changed or removed.
 * Removing asks first and says what customers will pay instead; the server keeps the record and its history.
 * API: DELETE /api/admin/delivery/rates/:id (saving is in RouteForm).
 */
import { useState } from "react";
import { MapPinIcon, MapPinnedIcon, PencilIcon, PlusIcon, RouteIcon, StoreIcon, Trash2Icon } from "lucide-react";
import Badge from "../../../../components/admin/Badge";
import DataTable, { type Column } from "../../../../components/admin/DataTable";
import { SearchInput } from "../../../../components/admin/Filters";
import { ConfirmDialog } from "../../../../components/admin/Modal";
import { Notice } from "../../../../components/admin/States";
import toast, { errorMessage } from "../../../../components/toast/toast";
import { deliveryRatesApi, type DeliveryPrices, type DeliveryRate } from "../../../../frontApisRoute/deliveryRates";
import { findRoutes, fromWords, METHOD_LABEL, toWords } from "../../lib/deliveryPricing";
import { date, money, plural } from "../../lib/format";
import RouteDialog from "./RouteDialog";
import ui from "../../../../components/admin/ui.module.css";
import styles from "./pricing.module.css";

/** Routes shown at first, and added by "Show more". */
const STEP = 20;

export default function RoutesTable({ prices, canWrite, onSaved }: { prices: DeliveryPrices; canWrite: boolean; onSaved: () => void }) {
  const { settings, rates } = prices;
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(STEP);
  const [editing, setEditing] = useState<DeliveryRate | "new" | null>(null);
  const [removing, setRemoving] = useState<DeliveryRate | null>(null);
  const [busy, setBusy] = useState(false);
  const found = findRoutes(rates, search), rows = found.slice(0, shown);

  const remove = async () => {
    setBusy(true);
    try {
      const { message } = await deliveryRatesApi.remove(removing!._id);
      toast.success(message);
      setRemoving(null);
      onSaved();
    } catch (failure) {
      toast.error(errorMessage(failure, "Unable to remove this route"));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<DeliveryRate>[] = [
    { key: "number", header: "#", render: (rate) => rows.indexOf(rate) + 1 },
    { key: "from", header: "Pickup", primary: true, render: (rate) => <span className={styles.end}><StoreIcon aria-hidden="true" /> {fromWords(rate)}</span> },
    { key: "to", header: "Delivery area", render: (rate) => <span className={styles.end}><MapPinIcon aria-hidden="true" /> <span>{toWords(rate)}{rate.town && <small>{rate.toRegion}</small>}</span></span> },
    { key: "fee", header: "Delivery fee", render: (rate) => <strong className={ui.num}>{money(rate.fee)}</strong> },
    { key: "status", header: "Status", render: (rate) => <Badge tone={rate.active ? "success" : "danger"}>{rate.active ? "Active" : "Not delivered"}</Badge> },
    { key: "updated", header: "Last updated", render: (rate) => <span className={ui.num} title={`By ${rate.updatedBy}`}>{date(rate.updatedAt, true)}</span> },
    ...(canWrite ? [{ key: "actions", header: "Actions", render: (rate: DeliveryRate) => {
      const name = `${fromWords(rate)} to ${toWords(rate)}`;
      return <span className={styles.rowActions}>
        <button type="button" aria-label={`Edit ${name}`} onClick={() => setEditing(rate)}><PencilIcon aria-hidden="true" /></button>
        <button type="button" data-danger aria-label={`Remove ${name}`} onClick={() => setRemoving(rate)}><Trash2Icon aria-hidden="true" /></button></span>;
    } }] : []),
  ];

  return (
    <section className={`${styles.panel} ${styles.routes}`} aria-labelledby="delivery-routes">
      <header>
        <RouteIcon aria-hidden="true" />
        <div><h2 id="delivery-routes">Delivery Routes &amp; Rates</h2><p>Areas and routes with their own price, for each product. Add, change or switch them off anytime.</p></div>
        <SearchInput label="Search routes" placeholder="Search routes..." value={search} onChange={(value) => { setSearch(value); setShown(STEP); }} />
        {canWrite && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setEditing("new")}><PlusIcon aria-hidden="true" /> Add Route</button>}
      </header>
      {rates.length > 0 && (!settings.feeEnabled || settings.method !== "zone") && <div className={styles.routesNote}><Notice tone="info">
        {settings.feeEnabled ? `These prices aren't charged: ${METHOD_LABEL[settings.method]} is in use.` : "These prices aren't charged while delivery collection is off."} A route marked "Not delivered" still can't be ordered on.</Notice></div>}
      <DataTable label="Delivery routes" className={styles.table} columns={columns} rows={rows} rowKey={(rate) => rate._id}
        empty={search ? { icon: MapPinnedIcon, title: "No route matches", text: "Try the name of a shop, a town or a region." }
          : { icon: MapPinnedIcon, title: "No routes yet", text: `Every delivery costs the standard fee of ${money(settings.deliveryFee)} until you add one.` }} />
      {found.length > shown && <p className={styles.more}>Showing {shown} of {plural(found.length, "route")} <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => setShown(shown + STEP)}>Show more</button></p>}
      {editing && <RouteDialog prices={prices} rate={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={onSaved} />}
      <ConfirmDialog open={!!removing} busy={busy} title="Remove this route?" confirmLabel="Remove route" onClose={() => setRemoving(null)} onConfirm={remove}
        message={removing && <>New orders from <b>{fromWords(removing)}</b> to <b>{toWords(removing)}</b> will cost what a wider route says, or the standard fee of {money(settings.deliveryFee)}.{!removing.active && " It is no longer marked as not delivered."} Orders already placed keep their fee.</>} />
    </section>
  );
}
