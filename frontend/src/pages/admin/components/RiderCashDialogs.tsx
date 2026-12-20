/**
 * The Rider Cash page's dialogs. Module: pages/admin/components; used by AdminRiderCash.
 * HandInDialog: the office counts a rider's cash for the orders listed; a difference needs a reason. Orders the rider
 *   delivers meanwhile stay with them, since only the listed ones are sent.
 * CheckPaymentDialog: what staff found for a mobile money payment they couldn't simply confirm: not found, or it was cash.
 * API: riderPaymentsApi.rider, handIn and check (the server checks delivery:write and records who did it).
 */
import { useState, type FormEvent } from "react";
import { LoaderCircleIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Modal from "../../../components/admin/Modal";
import { ErrorState, LoadingState, Notice } from "../../../components/admin/States";
import { riderPaymentsApi, type MomoPayment, type RiderCash } from "../../../frontApisRoute/riderPayments";
import { useResource } from "../../../hooks/useResource";
import { handInProblem } from "../../../utils/doorPayment";
import { date, money, plural } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

interface DialogProps { onClose: () => void; onSaved: () => void }

export function HandInDialog({ rider, onClose, onSaved }: DialogProps & { rider: RiderCash }) {
  const list = useResource(`admin-rider-cash:${rider._id}`, () => riderPaymentsApi.rider(rider._id));
  const [counted, setCounted] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const orders = list.data?.orders ?? [];
  const expected = Math.round(orders.reduce((sum, order) => sum + order.amount, 0) * 100) / 100;
  const more = (list.data?.held.orders ?? 0) - orders.length;
  const problem = handInProblem(counted, expected, reason);
  const difference = counted.trim() && Number.isFinite(Number(counted)) ? Math.round((Number(counted) - expected) * 100) / 100 : 0;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (problem || saving || !orders.length) return;
    setSaving(true);
    setError("");
    try {
      const { message } = await riderPaymentsApi.handIn(rider._id, { orders: orders.map((order) => order._id), counted: Number(counted), reason: reason.trim() });
      toast.success(message);
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save this hand-in"));
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} busy={saving} title={`Cash from ${rider.fullName}`} description="Count the cash together with the rider, then save."
      footer={<>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" form="hand-in" className={`${ui.button} ${ui.primary}`} disabled={!!problem || saving || !orders.length}>{saving && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} Cash received</button>
      </>}>
      {list.error && !list.data ? <ErrorState message={list.error} onRetry={list.reload} /> : !list.data ? <LoadingState label="Loading the rider's orders" /> : (
        <form id="hand-in" onSubmit={save} className={styles.stack16}>
          <dl className={styles.totals} style={{ maxHeight: 220, overflowY: "auto" }}>
            {orders.map((order) => <div key={order._id}><dt>#{order.number} · {date(order.at, true)}</dt><dd>{money(order.amount)}</dd></div>)}
            <div className={styles.totalRow}><dt>Expected for {plural(orders.length, "order")}</dt><dd>{money(expected)}</dd></div>
          </dl>
          {more > 0 && <Notice tone="info">Showing the oldest {orders.length} orders. {plural(more, "more order")} can be counted after this.</Notice>}
          <div className={ui.field}>
            <label className={ui.label} htmlFor="hand-in-counted">Cash you counted</label>
            <div className={ui.affix}><span className={ui.affixText}>GHS</span>
              <input id="hand-in-counted" className={`${ui.input} ${ui.num}`} type="number" min={0} step="0.01" inputMode="decimal" autoFocus value={counted} disabled={saving} onChange={(event) => setCounted(event.target.value)} />
            </div>
          </div>
          {difference !== 0 && <>
            <Notice tone="warning">{money(Math.abs(difference))} {difference < 0 ? "short" : "too much"}</Notice>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="hand-in-reason">What happened?</label>
              <textarea id="hand-in-reason" className={ui.textarea} rows={2} maxLength={300} value={reason} disabled={saving} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Gave too much change on one order" />
              <span className={ui.hint}>All the orders above count as handed in.{difference < 0 && " What is missing is kept under Missing cash until the rider repays it."}</span>
            </div>
          </>}
          {error && <Notice tone="error">{error}</Notice>}
        </form>
      )}
    </Modal>
  );
}

export function CheckPaymentDialog({ payment, onClose, onSaved }: DialogProps & { payment: MomoPayment }) {
  const [result, setResult] = useState<"problem" | "cash" | "">("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const rider = payment.rider?.fullName ?? "The rider";
  const choices = [
    ...(payment.check.state === "problem" ? [] : [{ value: "problem" as const, label: "I can't find the money", hint: "It moves to \"Not found\" until someone sorts it out" }]),
    { value: "cash" as const, label: "It was paid in cash", hint: `${rider} then holds ${money(payment.amount)} to hand in, and is told` },
  ];

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!result || !note.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      toast.success((await riderPaymentsApi.check(payment._id, result, note.trim())).message);
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save this check"));
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} busy={saving} title={`Order #${payment.number}: what did you find?`} description={`${money(payment.amount)}, transaction ID ${payment.reference}, recorded by ${rider}.`}
      footer={<>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" form="check-payment" className={`${ui.button} ${ui.primary}`} disabled={!result || !note.trim() || saving}>{saving && <LoaderCircleIcon className={ui.spin} aria-hidden="true" />} Save</button>
      </>}>
      <form id="check-payment" onSubmit={save} className={styles.stack16}>
        <div className={styles.choiceList} role="radiogroup" aria-label="What you found">
          {choices.map((choice) => (
            <label key={choice.value} className={styles.choice}>
              <input type="radio" name="check-result" checked={result === choice.value} disabled={saving} onChange={() => setResult(choice.value)} />
              <span className={styles.choiceMain}><span className={ui.cellPrimary}>{choice.label}</span><span className={ui.cellSecondary}>{choice.hint}</span></span>
            </label>
          ))}
        </div>
        <div className={ui.field}>
          <label className={ui.label} htmlFor="check-note">Note</label>
          <textarea id="check-note" className={ui.textarea} rows={2} maxLength={300} value={note} disabled={saving} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Not on today's statement. Called the rider." />
        </div>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Modal>
  );
}
