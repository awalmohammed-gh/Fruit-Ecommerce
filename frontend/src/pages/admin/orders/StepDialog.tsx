/**
 * StepDialog: asks before several orders change at once, or before an order is cancelled, then does it. Module:
 * pages/admin/orders. Parent: AdminOrders.tsx.
 * Props: step (lib/orderPage.ts STEPS), orders (those that can take it), left (how many of the chosen can't, so they
 * stay as they are), onClose, onChanged (some orders changed: load the list again).
 * API: adminOrdersApi.setStatuses, in pieces the server accepts. Every order keeps its own rules, so one that changed
 * meanwhile is refused with a reason, shown at the end, while the others go through.
 */
import { useState } from "react";
import { CircleCheckIcon, LoaderCircleIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Modal from "../../../components/admin/Modal";
import { adminOrdersApi } from "../../../frontApisRoute/orders";
import type { Order } from "../../../types";
import { number, plural } from "../lib/format";
import { inPieces, type OrderStep } from "../lib/orderPage";
import ui from "../../../components/admin/ui.module.css";
import styles from "./orders.module.css";

/** Orders sent in one request. The server takes up to 20; fewer keeps each request short and the count moving. */
const PIECE = 10;

interface Props { step: OrderStep; orders: Order[]; left: number; onClose: () => void; onChanged: () => void }

export default function StepDialog({ step, orders, left, onClose, onChanged }: Props) {
  const [sent, setSent] = useState<number | null>(null);
  const [result, setResult] = useState<{ changed: number; refused: { id: string; reason: string }[] } | null>(null);
  const cancelling = step.status === "Cancelled", busy = sent !== null && !result;
  const what = orders.length === 1 ? `order #${orders[0]!.number}` : plural(orders.length, "order");

  const run = async () => {
    let changed = 0;
    const refused: { id: string; reason: string }[] = [];
    setSent(0);
    try {
      for (const piece of inPieces(orders, PIECE)) {
        const answer = await adminOrdersApi.setStatuses(piece.map((order) => order._id), step.status);
        changed += answer.changed.length;
        refused.push(...answer.refused);
        setSent((count) => (count ?? 0) + piece.length);
      }
      if (refused.length) return setResult({ changed, refused });
      toast.success(`${plural(changed, "order")} ${step.done}`);
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, "Unable to change the orders"));
      onClose();
    } finally {
      onChanged();
    }
  };

  if (result) return (
    <Modal open onClose={onClose} title={result.changed ? `${plural(result.changed, "order")} ${step.done}` : "Nothing changed"} description={`${plural(result.refused.length, "order")} stayed as before:`}
      footer={<button type="button" className={`${ui.button} ${ui.primary}`} onClick={onClose}>Close</button>}>
      <ul className={styles.refused}>{result.refused.map(({ id, reason }) => <li key={id}><b>#{orders.find((order) => order._id === id)?.number}</b> {reason}</li>)}</ul>
    </Modal>
  );
  return (
    <Modal open onClose={onClose} busy={busy} title={`${step.many} ${what}?`} footer={<>
      <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={busy}>Go back</button>
      <button type="button" className={`${ui.button} ${cancelling ? ui.danger : ui.primary}`} onClick={run} disabled={busy}>
        {busy ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <CircleCheckIcon aria-hidden="true" />}
        {busy ? `${number(sent)} of ${number(orders.length)}` : `${step.many} ${what}`}
      </button>
    </>}>
      <p className={styles.ask}>
        {cancelling ? "The goods go back on sale and any rider is told to stop. This can't be undone. " : ""}
        {orders.length === 1 ? "The customer is" : "Each customer is"} told by notification and email.
        {left > 0 && ` ${plural(left, "chosen order")} can't take this step now and will stay as ${left === 1 ? "it is" : "they are"}.`}
      </p>
    </Modal>
  );
}
