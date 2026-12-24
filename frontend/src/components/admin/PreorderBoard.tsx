/**
 * PreorderBoard: a seller's pre-orders in one place. What is on pre-order and how much of it customers wait for, with
 * "Goods arrived" and "Change date" for each, and the waiting orders in the order they will be supplied.
 *
 * Module: components/admin, pre-orders. Used by pages/seller/SellerPreorders.tsx. The admin Pre-orders page has its own
 * list, and uses this file's parts for GreenFarm's products: ArrivalDialog, DateDialog and WaitingOrders.
 * Props: name (keys the data: one board never shows another seller's), client (frontApisRoute/preorders.ts), canWrite,
 * productLink and orderLink (where a row leads; without productLink the product is only named).
 * State: the open dialog. Hooks: useResource. Both changes answer with the refreshed board, shown at once.
 * States: loading, error with retry, nothing on pre-order, nobody waiting.
 * Security: the server scopes every product and order to the seller and checks the permissions on each change.
 */
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { BanknoteIcon, CalendarClockIcon, HourglassIcon, LoaderCircleIcon, PackageCheckIcon, ShoppingBagIcon, TriangleAlertIcon } from "lucide-react";
import toast, { errorMessage } from "../toast/toast";
import { newCheckoutKey } from "../../utils/orderLimits";
import { addDays, expectedText, MAX_PREORDER_DAYS, MAX_PREORDER_NOTE, shortDay, shortExpected, today } from "../../utils/preorders";
import type { PreorderBoardData, PreorderClient, PreorderOption, PreorderWaitingOrder } from "../../frontApisRoute/preorders";
import { useResource } from "../../hooks/useResource";
import { useLiveChanges, type LiveSource } from "../../hooks/useLiveChanges";
import { date, money, number } from "../../pages/admin/lib/format";
import Badge, { PreorderBadge } from "./Badge";
import DataTable, { type Column } from "./DataTable";
import Modal from "./Modal";
import Panel from "./Panel";
import StatCard from "./StatCard";
import { ErrorState, Notice } from "./States";
import Thumb from "./Thumb";
import ui from "./ui.module.css";
import styles from "./PreorderBoard.module.css";

interface BoardProps {
  name: string; client: PreorderClient; canWrite: boolean;
  productLink?: (productId: string) => string; orderLink: (order: PreorderWaitingOrder) => string;
  /** Who is watching (hooks/useLiveChanges.ts): the board loads again when orders or stock change. Null: never. */
  live?: LiveSource | null;
}

export default function PreorderBoard({ name, client, canWrite, productLink, orderLink, live = null }: BoardProps) {
  const board = useResource(`preorders:${name}`, client.list, name);
  // New pre-orders, goods recorded and dates changed elsewhere show within seconds; an open dialog stays as it is.
  useLiveChanges(live, ["orders", "products"], board.reload);
  const [dialog, setDialog] = useState<{ kind: "arrival" | "date"; option: PreorderOption } | null>(null);
  const { data } = board;
  if (board.error && !data) return <ErrorState message={board.error} onRetry={board.reload} />;

  const done = ({ message, ...next }: PreorderBoardData & { message: string }) => {
    board.update(() => next);
    setDialog(null);
    toast.success(message);
  };
  const loadingValue = <span className={ui.skeletonCell} style={{ width: 70, height: 26 }} aria-label="Loading" />;
  // The server sorts late ones first, then by date, so the first one on time that someone waits for is next.
  const late = data?.options.filter((option) => option.overdue).length ?? 0;
  const next = data?.options.find((option) => option.waiting > 0 && !option.overdue);

  const options: Column<PreorderOption>[] = [
    {
      key: "product", header: "Product", primary: true, render: (option) => (
        <div className={ui.productCell}>
          <Thumb src={option.image} />
          <div className={ui.cellStack}>
            {productLink ? <Link to={productLink(option.productId)} className={ui.cellPrimary} style={{ textDecoration: "none" }}>{option.name}</Link> : <span className={ui.cellPrimary}>{option.name}</span>}
            <span className={ui.cellSecondary}>{option.label} · {money(option.price)}</span>
          </div>
        </div>
      ),
    },
    { key: "status", header: "Status", render: (option) => <PreorderBadge state={option.state} overdue={option.overdue} /> },
    { key: "expected", header: "Expected", render: (option) => <div className={ui.cellStack}><span>{shortExpected(option)}</span><span className={ui.cellSecondary}>Pre-orders close {shortDay(option.closesAt)}</span></div> },
    { key: "reserved", header: "Pre-ordered", align: "right", render: (option) => <span className={ui.num}>{number(option.reserved)} of {number(option.limit)}</span> },
    { key: "waiting", header: "Still to come", align: "right", render: (option) => <div className={ui.cellStack}><strong className={ui.num}>{number(option.waiting)}</strong>{option.held > 0 && <span className={ui.cellSecondary}>{number(option.held)} set aside</span>}</div> },
    ...(canWrite ? [{
      key: "actions", header: "", align: "right" as const, render: (option: PreorderOption) => (
        <div className={ui.actions}>
          <button type="button" className={`${ui.button} ${ui.primary} ${ui.small}`} onClick={() => setDialog({ kind: "arrival", option })} aria-label={`Goods arrived: ${option.name}, ${option.label}`}>
            <PackageCheckIcon aria-hidden="true" /> Goods arrived
          </button>
          <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => setDialog({ kind: "date", option })} aria-label={`Change date of ${option.name}, ${option.label}`}>
            <CalendarClockIcon aria-hidden="true" /> Change date
          </button>
        </div>
      ),
    }] : []),
  ];

  return (
    <>
      {data?.suspended && <Notice tone="error">GreenFarm stopped your new pre-orders ({data.suspended.reason.replace(/\.$/, "")}). Please still supply the ones already placed.</Notice>}
      <section className={ui.statGrid} aria-label="Pre-order figures">
        <StatCard label="Orders waiting" icon={HourglassIcon} value={data ? number(data.totals.orders) : loadingValue} note="Confirmed once their goods are here" />
        <StatCard label="Worth" icon={BanknoteIcon} value={data ? money(data.totals.value) : loadingValue} note="Not counted as sales yet" />
        <StatCard label="Next to arrive" icon={CalendarClockIcon} value={data ? (next ? shortExpected(next).replace("around ", "") : "–") : loadingValue} note={next ? `${next.name}, ${next.label}` : "Nothing on the way"} />
        <StatCard label="Late" icon={TriangleAlertIcon} tone={late ? "danger" : "default"} value={data ? number(late) : loadingValue} note={late ? "Record the goods or change the date" : "Everything is on time"} />
      </section>

      <Panel flush title="On pre-order" description="Open a product to set it up for pre-orders, under Product availability.">
        <DataTable label="Products on pre-order" columns={options} rows={data?.options ?? null} rowKey={(option) => `${option.productId}:${option.variantId}`}
          loading={board.loading} error={board.error} onRetry={board.reload} skeletonRows={3} rowTone={(option) => (option.overdue ? "danger" : undefined)}
          empty={{ icon: CalendarClockIcon, title: "Nothing on pre-order", text: "When goods are on their way, open the product and choose “On pre-order”. Customers can then order before they arrive." }} />
      </Panel>
      <WaitingOrders board={board} orderLink={orderLink} />

      {dialog?.kind === "arrival" && <ArrivalDialog option={dialog.option} client={client} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "date" && <DateDialog option={dialog.option} client={client} onClose={() => setDialog(null)} onDone={done} />}
    </>
  );
}

interface WaitingProps { board: { data: PreorderBoardData | null; loading: boolean; error: string | null; reload: () => void }; orderLink: (order: PreorderWaitingOrder) => string }

/** The customers waiting for goods, in the order they will be supplied. Also on the admin Pre-orders page. */
export function WaitingOrders({ board: { data, loading, error, reload }, orderLink }: WaitingProps) {
  const columns: Column<PreorderWaitingOrder>[] = [
    { key: "number", header: "Order", primary: true, render: (order) => <div className={ui.cellStack}><Link to={orderLink(order)} className={`${ui.cellPrimary} ${ui.mono}`} style={{ textDecoration: "none" }}>#{order.number}</Link><span className={ui.cellSecondary}>{date(order.createdAt)}</span></div> },
    { key: "customer", header: "Customer", render: (order) => <div className={ui.cellStack}><span>{order.customer.firstName || "Customer"}</span><span className={ui.cellSecondary}>{order.deliveryArea}</span></div> },
    {
      key: "items", header: "Items", render: (order) => (
        <ul className={styles.items}>
          {order.items.map((item, index) => (
            <li key={`${item.variant ?? ""}-${index}`}>{number(item.quantity)} × {item.name}, {item.unit}{item.ready && <Badge tone="success">Here</Badge>}</li>
          ))}
        </ul>
      ),
    },
    { key: "expected", header: "Expected", render: (order) => (order.expectedFrom ? shortExpected({ expectedFrom: order.expectedFrom, expectedTo: order.expectedTo }) : "–") },
    { key: "subtotal", header: "Products", align: "right", render: (order) => <strong className={ui.num}>{money(order.subtotal)}</strong> },
  ];
  return (
    <Panel flush title="Waiting customers" description={data && data.totals.orders > data.orders.length ? `The first ${number(data.orders.length)} of ${number(data.totals.orders)}. Goods go to the oldest order first.` : "Goods go to the oldest order first."}>
      <DataTable label="Orders waiting for goods" columns={columns} rows={data?.orders ?? null} rowKey={(order) => order._id} loading={loading} error={error} onRetry={reload} skeletonRows={3}
        empty={{ icon: ShoppingBagIcon, title: "Nobody is waiting", text: "Pre-orders customers place appear here until their goods arrive." }} />
    </Panel>
  );
}

export interface DialogProps { option: Omit<PreorderOption, "state">; client: PreorderClient; onClose: () => void; onDone: (answer: PreorderBoardData & { message: string }) => void }

/** Runs a change, keeping the dialog open with the server's message when it is refused. */
function useChange(onDone: DialogProps["onDone"]) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (change: () => ReturnType<PreorderClient["arrival"]>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      onDone(await change());
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save this"));
      setBusy(false);
    }
  };
  return { busy, error, run };
}

/** Records how many arrived. The key stays the same while the number does, so a retry never counts the goods twice. */
export function ArrivalDialog({ option, client, onClose, onDone }: DialogProps) {
  const [{ value, key }, setEntry] = useState(() => ({ value: "", key: newCheckoutKey() }));
  const { busy, error, run } = useChange(onDone);
  const quantity = Number(value);
  const valid = value.trim() !== "" && Number.isInteger(quantity) && quantity > 0;
  // `waiting` already leaves out goods given to orders; `held` ones are here but not enough for the next order yet.
  const spare = quantity + option.held - option.waiting;
  const submit = (event: FormEvent) => { event.preventDefault(); if (valid) void run(() => client.arrival(option, quantity, key)); };
  return (
    <Modal open onClose={onClose} busy={busy} title="Goods arrived" description={`${option.name}, ${option.label}`}
      footer={
        <>
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="arrival-form" className={`${ui.button} ${ui.primary}`} disabled={!valid || busy}>{busy && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} Record goods</button>
        </>
      }>
      <form id="arrival-form" onSubmit={submit} className={styles.form}>
        <p className={styles.text}>{option.waiting ? `Customers are waiting for ${number(option.waiting)}${option.held ? `, and ${number(option.held)} are set aside already` : ""}.` : "Nobody is waiting for this now, so it goes straight on sale."}</p>
        <div className={ui.field}>
          <label className={ui.label} htmlFor="arrival-quantity">How many arrived?</label>
          <input id="arrival-quantity" className={`${ui.input} ${ui.num}`} type="number" min={1} step={1} inputMode="numeric" autoFocus value={value} disabled={busy}
            onChange={(event) => setEntry({ value: event.target.value, key: newCheckoutKey() })} aria-describedby="arrival-note" />
          <span id="arrival-note" className={ui.hint}>Count only the good ones, in units of “{option.label}”.</span>
        </div>
        {valid && option.waiting > 0 && (
          <Notice tone="info">{spare >= 0
            ? `Enough for everyone waiting.${spare ? ` ${number(spare)} more will go on sale.` : ""} Each order is confirmed once all its items are here.`
            : `${number(-spare)} short. The oldest orders are supplied first and the others keep waiting.`}</Notice>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}

/** A new expected date, with the reason customers are given. They can cancel free of charge, as before. */
export function DateDialog({ option, client, onClose, onDone }: DialogProps) {
  const [expectedFrom, setFrom] = useState("");
  const [expectedTo, setTo] = useState("");
  const [reason, setReason] = useState("");
  const { busy, error, run } = useChange(onDone);
  const first = addDays(today(), 1), last = addDays(today(), MAX_PREORDER_DAYS);
  const valid = !!expectedFrom && !!reason.trim() && (!expectedTo || expectedTo >= expectedFrom);
  const submit = (event: FormEvent) => { event.preventDefault(); if (valid) void run(() => client.changeDate(option, { expectedFrom, expectedTo: expectedTo || null, reason: reason.trim() })); };
  return (
    <Modal open onClose={onClose} busy={busy} title="Change the expected date" description={`${option.name}, ${option.label}: now ${expectedText(option)}`}
      footer={
        <>
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="date-form" className={`${ui.button} ${ui.primary}`} disabled={!valid || busy}>{busy && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} {option.waiting ? "Change and tell customers" : "Change date"}</button>
        </>
      }>
      <form id="date-form" onSubmit={submit} className={styles.form}>
        <div className={styles.dates}>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="date-from">New expected date</label>
            <input id="date-from" className={ui.input} type="date" required min={first} max={last} value={expectedFrom} disabled={busy} onChange={(event) => setFrom(event.target.value)} />
          </div>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="date-to">Or up to <span className={ui.optional}>(optional)</span></label>
            <input id="date-to" className={ui.input} type="date" min={expectedFrom || first} max={last} value={expectedTo} disabled={busy} onChange={(event) => setTo(event.target.value)} />
          </div>
        </div>
        <div className={ui.field}>
          <label className={ui.label} htmlFor="date-reason">Why it changed</label>
          <textarea id="date-reason" className={ui.textarea} rows={2} required maxLength={MAX_PREORDER_NOTE} value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} placeholder="e.g. The harvest is a week late." />
          <span className={ui.hint}>{option.waiting ? "The customers waiting are told, with this reason. They can cancel free of charge." : "Nobody is waiting, so nobody is told."}</span>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}
