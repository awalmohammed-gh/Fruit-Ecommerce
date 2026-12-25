/**
 * Recording a refund. Module: admin, finance. Used by FinanceRefunds.tsx.
 * First the order number; then which items and how many, whether the delivery fee goes back, who pays for it, and how the
 * customer got the money. The server works out every sum (POST /admin/finance/refunds/sums) as the choices change, and
 * refuses to save if the sum on screen is no longer right. Staff give the money back first; this only records it.
 *
 * Props: number (an order to open at once, or ""), onClose, onSaved. State: the order asked for and the choices.
 */
import { useState, type FormEvent } from "react";
import { MinusIcon, PlusIcon, SearchIcon } from "lucide-react";
import FormDialog, { RadioList, TextField } from "../../../components/admin/FormDialog";
import Modal from "../../../components/admin/Modal";
import { LoadingState, Notice } from "../../../components/admin/States";
import { financeApi, type RefundableOrder, type RefundChoice } from "../../../frontApisRoute/finance";
import { useResource } from "../../../hooks/useResource";
import { useSubmit } from "../../../hooks/useSubmit";
import { date, money } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

interface DialogProps { onClose: () => void; onSaved: () => void }

export default function RefundDialog({ number, onClose, onSaved }: DialogProps & { number: string }) {
  const [text, setText] = useState(number);
  const [asked, setAsked] = useState(number);
  const found = useResource(asked ? `admin-refundable:${asked}` : null, () => financeApi.refundable(asked), asked);
  if (found.data && !found.data.problem) return <Choose data={found.data} onClose={onClose} onSaved={onSaved} />;

  const find = (event: FormEvent) => {
    event.preventDefault();
    const next = text.replace(/[#\s]/g, "").toUpperCase();
    if (next === asked) found.reload(); else setAsked(next);
  };
  return (
    <Modal open onClose={onClose} title="Record a refund" description="Give the customer their money first, then record it here.">
      <div className={styles.stack16}>
        <form className={styles.stack16} onSubmit={find}>
          <TextField label="Order number" value={text} onChange={setText} max={24} autoFocus placeholder="e.g. D67DAC12" hint="On the customer's order page, receipt and email." />
          <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!text.trim() || found.loading}><SearchIcon aria-hidden="true" /> Find the order</button>
        </form>
        {found.loading ? <LoadingState label="Looking for the order" /> : found.data?.problem ? <Notice tone="warning">#{found.data.order.number}: {found.data.problem}</Notice> : found.error && <Notice tone="error">{found.error}</Notice>}
      </div>
    </Modal>
  );
}

/** The refund itself, for an order that can have one. */
function Choose({ data, onClose, onSaved }: DialogProps & { data: RefundableOrder }) {
  const { order, lines } = data;
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [deliveryFee, setDeliveryFee] = useState(false);
  const [paidBy, setPaidBy] = useState<"seller" | "greenfarm" | "">(order.seller ? "" : "greenfarm");
  const [method, setMethod] = useState(order.method);
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const { busy, error, submit } = useSubmit("Unable to record this refund");
  const items = lines.flatMap(({ line }) => (counts[line] ? [{ line, quantity: counts[line] }] : []));
  // Who pays changes the seller's side of the sum, not what the customer gets, so a sum can be shown before it is chosen.
  const choice: RefundChoice = { order: order._id, items, deliveryFee, paidBy: paidBy || "greenfarm" };
  const chosen = items.length > 0 || deliveryFee;
  const key = chosen ? JSON.stringify(choice) : null;
  const sums = useResource(key && `admin-refund-sums:${key}`, () => financeApi.refundSums(choice), key);
  const total = sums.data?.sums;
  const set = (line: number, count: number) => setCounts((current) => ({ ...current, [line]: count }));
  const complete = !!total && !sums.loading && !!paidBy && !!reason.trim() && (method === "cash" || !!reference.trim());

  return (
    <FormDialog wide title={`Refund for order #${order.number}`} submitLabel={total ? `Record refund of ${money(total.total)}` : "Record refund"} busy={busy} error={error} disabled={!complete} onClose={onClose}
      description={`${order.customer || "The customer"} paid ${money(order.total)}${order.paidAt ? ` on ${date(order.paidAt)}` : ""}${order.refunded ? `, and already got ${money(order.refunded)} back` : ""}.`}
      onSubmit={() => { if (total) void submit(() => financeApi.refund({ ...choice, method, reference: method === "cash" ? "" : reference.trim(), reason: reason.trim(), expected: total.total, refunded: order.refunded }), onSaved); }}>
      <div className={ui.field}>
        <span className={ui.label} id="refund-items">What is the refund for?</span>
        <div className={styles.summaryList} role="group" aria-labelledby="refund-items">
          {lines.map((line) => {
            const count = counts[line.line] ?? 0;
            return (
              <div key={line.line} className={styles.refundLine}>
                <span className={ui.cellStack}><span className={ui.cellPrimary}>{line.name}</span><span className={ui.cellSecondary}>{line.unit}, {money(line.price)} each. {line.left === line.quantity ? `${line.quantity} bought.` : line.left ? `${line.left} of ${line.quantity} left to refund.` : "Already refunded."}</span></span>
                <span className={styles.stepper} role="group" aria-label={`How many of ${line.name}, ${line.unit}`}>
                  <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy || !count} onClick={() => set(line.line, count - 1)} aria-label={`One less ${line.name}`}><MinusIcon aria-hidden="true" /></button>
                  <output className={styles.refundCount} aria-live="polite">{count}</output>
                  <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy || count >= line.left} onClick={() => set(line.line, count + 1)} aria-label={`One more ${line.name}`}><PlusIcon aria-hidden="true" /></button>
                </span>
              </div>
            );
          })}
        </div>
      </div>
      {order.deliveryFee > 0 && <label className={ui.switchRow}>
        <span className={ui.cellStack}><span className={ui.cellPrimary}>Give the delivery fee back too</span><span className={ui.cellSecondary}>{money(order.deliveryFee)}. GreenFarm always pays for this part.</span></span>
        <input type="checkbox" role="switch" className={ui.switch} checked={deliveryFee} disabled={busy} onChange={(event) => setDeliveryFee(event.target.checked)} />
      </label>}
      {order.deliveryRefunded && <p className={ui.hint} style={{ margin: 0 }}>The delivery fee was already given back.</p>}
      {order.seller && <RadioList<"seller" | "greenfarm"> label="Who pays for the goods?" value={paidBy} onChange={setPaidBy} disabled={busy} choices={[
        { value: "seller", label: order.seller, hint: "The goods were bad, missing or wrong. It is taken from the seller's next payment. A staff member's refund waits for a second approval first." },
        { value: "greenfarm", label: "GreenFarm", hint: "It went wrong on the way, or GreenFarm chooses to. The seller keeps their money." }]} />}
      <RadioList<"cash" | "mobile-money"> label="How did the customer get the money?" value={method} onChange={setMethod} disabled={busy} choices={[{ value: "cash", label: "In cash" }, { value: "mobile-money", label: "By mobile money" }]} />
      {method === "mobile-money" && <TextField label="Transaction ID" value={reference} onChange={setReference} max={40} disabled={busy} hint="From the mobile money message when you sent it." />}
      <TextField label="Reason" value={reason} onChange={setReason} lines={2} disabled={busy} placeholder="e.g. Two of the tomatoes boxes were spoiled" hint="The customer reads this, and the seller too if they pay for it." />
      {chosen && (sums.error ? <Notice tone="error">{sums.error}</Notice> : <dl className={styles.totals} aria-live="polite" aria-busy={sums.loading} style={{ padding: "12px 0 0" }}>
        <div><dt>Goods</dt><dd>{total ? money(total.goods) : "…"}</dd></div>
        {!!total?.tax && <div><dt>Tax on them</dt><dd>{money(total.tax)}</dd></div>}
        {!!total?.deliveryFee && <div><dt>Delivery fee</dt><dd>{money(total.deliveryFee)}</dd></div>}
        <div className={styles.totalRow}><dt>The customer gets</dt><dd>{total ? money(total.total) : "…"}</dd></div>
        {paidBy === "seller" && !!total?.goods && <div><dt>Taken from {order.seller}</dt><dd>{money(Math.round((total.goods - total.commission) * 100) / 100)}</dd></div>}
      </dl>)}
    </FormDialog>
  );
}
