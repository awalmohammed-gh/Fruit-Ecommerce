/**
 * GiveOrders: the window that gives several orders to riders at once. Module: pages/admin/delivery. Parent:
 * AdminDeliveryAssignments. Three ways in, one window:
 *   bulk    the orders chosen in the table (or all that need a rider), nobody suggested;
 *   area    all that need a rider, each with a rider suggested who lives where it goes;
 *   failed  the orders a rider could not deliver, with another rider suggested than the one who tried.
 * Nothing is sent before the office presses the button: each order keeps its own choice, and one left on "Nobody yet"
 * stays where it is. The orders of one checkout are one row, because one rider brings them together.
 * API: deliveryAdminApi.waiting and partners to fill it, assignMany to send it, in pieces. An order that changed
 * meanwhile is refused with a reason, shown at the end, while the others go through.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRightIcon, LoaderCircleIcon, TruckIcon, UsersRoundIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Modal from "../../../components/admin/Modal";
import { EmptyState, ErrorState, LoadingState, Notice } from "../../../components/admin/States";
import { deliveryAdminApi, type DeliveryFilters, type PartnerRow } from "../../../frontApisRoute/delivery";
import { useResource } from "../../../hooks/useResource";
import { number, plural } from "../lib/format";
import { loadsOf, suggestRiders, waitingState, type Load } from "../lib/deliveryPage";
import { inPieces } from "../lib/orderPage";
import type { Quick } from "./QuickActions";
import ui from "../../../components/admin/ui.module.css";
import list from "../orders/orders.module.css";
import styles from "./delivery.module.css";

/** Orders asked for at once, and orders sent in one request. The server takes up to 100 and 20. */
const MOST = 100, PIECE = 10;
const TITLE: Record<Exclude<Quick, "map">, { title: string; text: string }> = {
  bulk: { title: "Bulk assign riders", text: "Choose a rider for each order, or one rider for all of them." },
  area: { title: "Auto-assign by area", text: "Each order got a rider who lives where it goes and has the fewest orders. Change what you like, then send." },
  failed: { title: "Reassign failed deliveries", text: "Each order got another rider than the one who tried. Change what you like, then send." },
};

interface Props { mode: Exclude<Quick, "map">; ids: string[]; filters: DeliveryFilters; onClose: () => void; onDone: () => void }

export default function GiveOrders({ mode, ids, filters, onClose, onDone }: Props) {
  const query = { ...filters, issues: mode === "failed" ? ("true" as const) : ("" as const), limit: MOST };
  const waiting = useResource("give-orders", () => deliveryAdminApi.waiting(query));
  const partners = useResource("give-orders-riders", () => deliveryAdminApi.partners(true));
  const riders = partners.data?.partners;
  const loads = useMemo(() => loadsOf((waiting.data?.orders ?? []).filter((order) => !ids.length || ids.includes(order._id))), [waiting.data, ids]);
  const suggested = useMemo(() => (mode === "bulk" || !riders ? {} : suggestRiders(loads, riders)), [mode, loads, riders]);
  // Only what the office changed is kept; the rest follows the suggestion. "" means nobody yet.
  const [changed, setChanged] = useState<Record<string, string>>({});
  const [sent, setSent] = useState<number | null>(null);
  const [result, setResult] = useState<{ given: number; refused: { id: string; reason: string }[] } | null>(null);
  // Why riders at the cash limit get orders anyway: the server refuses them without it (security audit GF-07).
  const [cashReason, setCashReason] = useState("");

  const riderOf = (load: Load) => changed[load.key] ?? suggested[load.key] ?? "";
  const ready = loads.filter(riderOf), orders = ready.flatMap((load) => load.orders.map((order) => ({ orderId: order._id, partnerId: riderOf(load) })));
  const added = (id: string) => orders.filter((order) => order.partnerId === id).length;
  const overLimit = [...new Set(orders.map((order) => order.partnerId))].map((id) => riders?.find((rider) => rider._id === id)).filter((rider) => rider?.atCashLimit);
  const needsReason = overLimit.length > 0 && !cashReason.trim();
  const areas = [...new Set(loads.map((load) => load.area))].sort();
  const busy = sent !== null && !result, error = waiting.error ?? partners.error;
  const { title, text } = TITLE[mode];

  const send = async () => {
    let given = 0;
    const refused: { id: string; reason: string }[] = [];
    setSent(0);
    try {
      for (const piece of inPieces(orders, PIECE)) {
        const answer = await deliveryAdminApi.assignMany(piece, "", overLimit.length ? cashReason.trim() : "");
        given += answer.given.length;
        refused.push(...answer.refused);
        setSent((count) => (count ?? 0) + piece.length);
      }
      if (refused.length) return setResult({ given, refused });
      toast.success(`${plural(given, "order")} given to ${given === 1 ? "a rider" : "riders"}`);
      onClose();
    } catch (failure) {
      toast.error(errorMessage(failure, given ? `Only ${plural(given, "order")} went through. Check the list and try again.` : "Unable to give the orders to riders"));
      onClose();
    } finally {
      onDone();
    }
  };

  if (result) return (
    <Modal open onClose={onClose} title={result.given ? `${plural(result.given, "order")} given to riders` : "Nothing changed"} description={`${plural(result.refused.length, "order")} stayed without a rider:`}
      footer={<button type="button" className={`${ui.button} ${ui.primary}`} onClick={onClose}>Close</button>}>
      <ul className={list.refused}>{result.refused.map(({ id, reason }) => <li key={id}><b>#{waiting.data?.orders.find((order) => order._id === id)?.number}</b> {reason}</li>)}</ul>
    </Modal>
  );

  /** Riders of the order's own area first; then everyone else. */
  const choices = (load: Load | null) => {
    const option = (rider: PartnerRow) => <option key={rider._id} value={rider._id}>
      {rider.fullName} · {rider.city} · {plural(rider.activeDeliveries + added(rider._id), "order")}{rider.atCashLimit ? " · must hand in cash" : ""}</option>;
    if (!load) return riders!.map(option);
    const near = riders!.filter((rider) => rider.region === load.area), far = riders!.filter((rider) => rider.region !== load.area);
    return <>{!!near.length && <optgroup label={`Lives in ${load.area}`}>{near.map(option)}</optgroup>}{!!far.length && <optgroup label="Other areas">{far.map(option)}</optgroup>}</>;
  };
  const missing = loads.length - ready.length;

  return (
    <Modal open wide onClose={onClose} busy={busy} title={title} description={text} footer={<>
      {!!loads.length && !!riders?.length && <p className={styles.giveCount} role="status">{plural(orders.length, "order")} ready to send{missing > 0 && `, ${number(missing)} without a rider`}</p>}
      <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={busy}>Cancel</button>
      <button type="button" className={`${ui.button} ${ui.primary}`} onClick={send} disabled={busy || !orders.length || needsReason}>
        {busy ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <TruckIcon aria-hidden="true" />}
        {busy ? `${number(sent)} of ${number(orders.length)}` : orders.length ? `Give out ${plural(orders.length, "order")}` : "Give out orders"}
      </button>
    </>}>
      {error && (!waiting.data || !riders) ? <ErrorState message={error} onRetry={() => { waiting.reload(); partners.reload(); }} />
        : !waiting.data || !riders ? <LoadingState label="Loading orders and riders" />
        : !loads.length ? <EmptyState icon={TruckIcon} title="No order needs a rider here" text="Orders the customer's own rider collects are handed over one by one." />
        : !riders.length ? <EmptyState icon={UsersRoundIcon} title="No riders yet" text={<>Only approved riders who have signed up can take orders. See <Link to="/admin/delivery/applications" onClick={onClose}>Delivery Applications</Link>.</>} />
        : <div className={styles.give}>
          {mode !== "bulk" && missing > 0 && Object.keys(changed).length === 0 && <Notice tone="info">{missing === 1 ? "One delivery has" : `${number(missing)} deliveries have`} no rider in the same area who is free to take {missing === 1 ? "it" : "them"}. Choose one yourself, or leave {missing === 1 ? "it" : "them"} for later.</Notice>}
          {waiting.data.pagination.total > MOST && <Notice tone="info">These are the {number(MOST)} orders waiting longest. Open this again for the rest.</Notice>}
          {overLimit.length > 0 && <div className={ui.field}>
            <label className={ui.label} htmlFor="give-cash-reason">{overLimit.map((rider) => rider!.fullName).join(", ")} must hand in cash first. Why give them orders anyway?</label>
            <textarea id="give-cash-reason" className={ui.textarea} maxLength={300} value={cashReason} onChange={(event) => setCashReason(event.target.value)} style={{ minHeight: 60 }}
              placeholder="e.g. The only riders working today. They hand in after this trip." />
            <span className={ui.hint}>Kept in the audit log with your name. Or choose other riders.</span>
          </div>}
          <label className={styles.giveAll}><span>One rider for all</span>
            <select className={ui.select} value="" onChange={(event) => setChanged(Object.fromEntries(loads.map((load) => [load.key, event.target.value])))}>
              <option value="" disabled>Choose a rider</option>{choices(null)}
            </select></label>
          {areas.map((area) => (
            <section key={area} className={styles.giveArea}>
              <h3>{area}<span>{plural(riders.filter((rider) => rider.region === area).length, "rider")} here</span></h3>
              <ul>{loads.filter((load) => load.area === area).map((load) => {
                const [first] = load.orders, last = load.orders.find((order) => order.lastAttempt)?.lastAttempt, chosen = riderOf(load), rider = riders.find(({ _id }) => _id === chosen);
                return (
                  <li key={load.key} data-ready={chosen ? "" : undefined}>
                    <div><b>{load.orders.map((order) => `#${order.number}`).join(", ")}</b>
                      <span>{[...new Set(load.orders.map((order) => order.pickupFrom?.name ?? "GreenFarm"))].join(" + ")} <ArrowRightIcon aria-label="to" /> {load.city}</span>
                      {last ? <em>{last.rider} tried{last.reason && `: ${last.reason}`}</em> : <small>{first!.customer.name} · {waitingState(first!).label}</small>}</div>
                    <div>
                      <select className={ui.select} aria-label={`Rider for ${load.orders.map((order) => `#${order.number}`).join(", ")}`} value={chosen} onChange={(event) => setChanged({ ...changed, [load.key]: event.target.value })}>
                        <option value="">Nobody yet</option>{choices(load)}
                      </select>
                      {rider?.atCashLimit ? <em>Must hand in cash first</em> : rider && last?.riderId === rider._id ? <em>The same rider who tried</em> : null}
                    </div>
                  </li>
                );
              })}</ul>
            </section>
          ))}
        </div>}
    </Modal>
  );
}
