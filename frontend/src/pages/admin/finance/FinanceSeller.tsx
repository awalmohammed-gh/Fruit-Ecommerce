/**
 * One seller's money (/admin/finance/sellers/:vendorId). Module: admin, finance.
 * Paying by hand happens in two steps, because the money is sent from GreenFarm's own mobile money or bank:
 *   1. "Start payment" fixes the orders, the amount and the account, so nobody else can pay the same orders;
 *   2. after sending it, its transaction ID is recorded, or the payment is cancelled and the orders are ready again.
 * When the Super Admin allows it, staff can choose Paystack instead: it sends the money and its own answer finishes the
 * payment. If it needs a code or takes longer, the payment stays here as "being sent" with what to do.
 *
 * A seller can ask for their money (a withdrawal request). Paying them answers it; "Say no" refuses it with a reason.
 *
 * Props: none. State: the open dialog. Hooks: useResource (scoped to the seller), useSubmit, useAdminAuth.
 * API: financeApi.seller, pay, markPaid, cancelPayout, checkPayout, confirmPayout, correct, refuseWithdrawal (finance:write to change; the server checks the amount and
 * the account against what was on screen, and refuses staff who belong to the business).
 */
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeftIcon, BanknoteIcon, CheckIcon, ClockIcon, HandCoinsIcon, ScaleIcon } from "lucide-react";
import PageHeader from "../../../components/admin/PageHeader";
import Panel from "../../../components/admin/Panel";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import Badge from "../../../components/admin/Badge";
import FormDialog, { NumberField, RadioList, TextField } from "../../../components/admin/FormDialog";
import StatCard from "../../../components/admin/StatCard";
import { EmptyState, ErrorState, LoadingState, Notice } from "../../../components/admin/States";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { adminCan } from "../../../frontApisRoute/auth";
import { financeApi, type Payout, type SellerMoney, type UnpaidOrder } from "../../../frontApisRoute/finance";
import { useResource } from "../../../hooks/useResource";
import { useSubmit } from "../../../hooks/useSubmit";
import { date, money, plural } from "../lib/format";
import { payoutColumns } from "./payouts";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

const signed = (value: number) => (value < 0 ? `−${money(-value)}` : `+${money(value)}`);
const orderColumns = (withState: boolean): Column<UnpaidOrder>[] => [
  { key: "order", header: "Order", primary: true, render: (order) => <div className={ui.cellStack}><span className={ui.cellPrimary}>#{order.number}</span><span className={ui.cellSecondary}>Paid {date(order.paidAt, true)}</span></div> },
  { key: "goods", header: "Goods", align: "right", render: (order) => <span className={ui.num}>{money(order.subtotal)}</span> },
  { key: "part", header: "GreenFarm keeps", align: "right", render: (order) => <span className={ui.num}>{money(order.part)}</span> },
  { key: "net", header: "Seller gets", align: "right", render: (order) => <strong className={ui.num}>{money(order.net)}</strong> },
  ...(withState ? [{ key: "state", header: "", render: (order: UnpaidOrder) => order.state === "waiting" ? <Badge tone="warning">Not with GreenFarm yet</Badge> : <Badge tone="info">Waiting days</Badge> }] : []),
];
type Account = Pick<NonNullable<SellerMoney["details"]>, "provider" | "number" | "name"> & { branch?: string | undefined };
const Where = ({ to }: { to: Account }) => (
  <dl className={styles.summaryList}>
    <div><dt>Send to</dt><dd>{to.provider}{to.branch ? `, ${to.branch}` : ""}</dd></div>
    <div><dt>Number</dt><dd className={ui.num}>{to.number}</dd></div>
    <div><dt>Name on the account</dt><dd>{to.name}</dd></div>
  </dl>
);

interface Answer { message: string; payout?: Payout }
interface DialogProps { data: SellerMoney; onClose: () => void; onSaved: (answer: Answer) => void }
/** Paystack can answer that the money wasn't sent. The page then says so in red, so no green message is shown. */
const fromPaystack = async (request: Promise<Required<Answer>>) => {
  const answer = await request;
  return answer.payout.status === "cancelled" ? { ...answer, message: "" } : answer;
};

function PayDialog({ data, onClose, onSaved }: DialogProps) {
  const { busy, error, submit } = useSubmit("Unable to start this payment");
  const { next, details, seller, paystack } = data;
  const [via, setVia] = useState<Payout["via"]>(paystack && !paystack.whyNot ? "paystack" : "hand");
  const auto = via === "paystack";
  if (!details) return null;
  return (
    <FormDialog title={`Pay ${money(next.amount)} to ${seller.name}`} description={`For ${plural(next.orders.length, "order")}${next.corrections.length ? ` and ${plural(next.corrections.length, "correction")}` : ""}.`} submitLabel={auto ? `Send ${money(next.amount)} now` : "Start payment"} busy={busy} error={error} onClose={onClose}
      onSubmit={() => { void submit(() => fromPaystack(financeApi.pay(seller._id, { expected: next.amount, detailsAt: details.changedAt, via })), onSaved); }}>
      {paystack && !paystack.whyNot && <RadioList label="Who sends the money?" value={via} onChange={setVia} disabled={busy} choices={[{ value: "paystack", label: "Paystack", hint: "Leaves GreenFarm's Paystack balance now" }, { value: "hand", label: "I send it myself", hint: "Then record the transaction ID" }]} />}
      <Where to={details} />
      {paystack?.whyNot && <Notice tone="info">{paystack.whyNot}</Notice>}
      {details.changedRecently && <Notice tone="warning">This account was changed on {date(details.changedAt, true)}. Phone the seller to make sure they did it before you send money.</Notice>}
      {!auto && <Notice tone="info">After this, send the money yourself, then come back and record its transaction ID.</Notice>}
      {auto && <Notice tone="warning">{paystack?.test ? "This is a Paystack test key: no real money is sent, but the orders are marked as paid." : "The money goes straight away and can't be called back. Check the number and the name first."}</Notice>}
    </FormDialog>
  );
}

function FinishDialog({ payout, cancel, onClose, onSaved }: { payout: Payout; cancel: boolean; onClose: () => void; onSaved: DialogProps["onSaved"] }) {
  const [text, setText] = useState("");
  const { busy, error, submit } = useSubmit(cancel ? "Unable to cancel this payment" : "Unable to record this payment");
  return (
    <FormDialog title={cancel ? "Cancel this payment?" : `${money(payout.amount)} was sent`} submitLabel={cancel ? "Cancel payment" : "Record as paid"} danger={cancel} busy={busy} error={error} disabled={!text.trim()} onClose={onClose}
      description={cancel ? "Only if the money was not sent. Its orders can then be paid again." : "Check that the money left GreenFarm's account first. The seller is told."}
      onSubmit={() => { void submit(() => (cancel ? financeApi.cancelPayout(payout._id, text.trim()) : financeApi.markPaid(payout._id, text.trim())), onSaved); }}>
      {cancel ? <TextField label="Why?" value={text} onChange={setText} lines={2} autoFocus disabled={busy} placeholder="e.g. The number was refused by the network" />
        : <TextField label="Transaction ID or bank reference" value={text} onChange={setText} max={60} autoFocus disabled={busy} hint="From the mobile money message or the bank. Each one can be used once." />}
    </FormDialog>
  );
}

/**
 * A payment a staff member started, waiting for a second person (security audit GF-05). The Super Admin or another
 * finance administrator approves it; the one who started it can only cancel it. Nothing is sent until then.
 */
function ApprovalPanel({ payout, canApprove, canWrite, onCancel, onSaved }: { payout: Payout; canApprove: boolean; canWrite: boolean; onCancel: () => void; onSaved: DialogProps["onSaved"] }) {
  const { busy, error, submit } = useSubmit("Unable to approve this payment");
  return (
    <div className={styles.stack16}>
      <Notice tone="warning">{canApprove
        ? `${payout.startedBy} started this payment. Check the amount and the account, then approve it.${payout.via === "paystack" ? " Paystack sends the money as soon as you approve." : " Then the money can be sent and recorded."}`
        : "This payment waits for approval by the Super Admin or another finance administrator. Don't send the money yet."}</Notice>
      {error && <Notice tone="error">{error}</Notice>}
      {canWrite && <div className={styles.actionBarEnd}>
        <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy} onClick={onCancel}>Cancel this payment</button>
        {canApprove && <button type="button" className={`${ui.button} ${ui.primary}`} disabled={busy} onClick={() => { void submit(() => fromPaystack(financeApi.approvePayout(payout._id)), onSaved); }}><CheckIcon aria-hidden="true" /> Approve {money(payout.amount)}</button>}
      </div>}
    </div>
  );
}

/** A payment Paystack is sending: where it is now, the code it may ask for, and asking it again. */
function PaystackPayment({ payout, canWrite, onSaved }: { payout: Payout; canWrite: boolean; onSaved: DialogProps["onSaved"] }) {
  const [code, setCode] = useState("");
  const { busy, error, submit } = useSubmit("Unable to ask Paystack");
  const done = (answer: Answer) => { setCode(""); onSaved(answer); };
  return (
    <form className={styles.stack16} noValidate onSubmit={(event) => { event.preventDefault(); void submit(() => fromPaystack(financeApi.confirmPayout(payout._id, code.trim())), done); }}>
      <Notice tone={payout.needsCode ? "warning" : "info"}>{payout.needsCode ? "Paystack sent a code to your business's phone. The money goes once you type it here." : "Paystack is sending this money. Don't send it yourself. To see whether it arrived, press Check with Paystack."}</Notice>
      {canWrite && payout.needsCode && <TextField label="Code from Paystack" value={code} onChange={setCode} max={8} disabled={busy} />}
      {error && <Notice tone="error">{error}</Notice>}
      {canWrite && <div className={styles.actionBarEnd}>
        <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy} onClick={() => { void submit(() => fromPaystack(financeApi.checkPayout(payout._id)), done); }}>Check with Paystack</button>
        {payout.needsCode && <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={busy || !/^\d{4,8}$/.test(code.trim())}><CheckIcon aria-hidden="true" /> Send the money</button>}
      </div>}
    </form>
  );
}

function RefuseDialog({ data, onClose, onSaved }: DialogProps) {
  const [reason, setReason] = useState("");
  const { busy, error, submit } = useSubmit("Unable to refuse this request");
  return (
    <FormDialog title={`Say no to ${data.seller.name}?`} description="The money stays theirs, and they can ask again. They get your reason in Seller Center and by email." submitLabel="Refuse request" danger busy={busy} error={error} disabled={!reason.trim()} onClose={onClose}
      onSubmit={() => { void submit(() => financeApi.refuseWithdrawal(data.seller._id, reason.trim()), onSaved); }}>
      <TextField label="Why?" value={reason} onChange={setReason} lines={2} autoFocus disabled={busy} placeholder="e.g. The name on the account is not the owner's" hint="The seller reads this." />
    </FormDialog>
  );
}

function CorrectDialog({ data, onClose, onSaved }: DialogProps) {
  const [way, setWay] = useState<"add" | "take">("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const { busy, error, submit } = useSubmit("Unable to save this correction");
  const value = Math.round(Number(amount) * 100) / 100;
  const ok = value > 0 && value === Number(amount);
  return (
    <FormDialog title={`Correct ${data.seller.name}'s money`} description="For a mistake. It is counted in the next payment, and the seller is told why." submitLabel="Save correction" busy={busy} error={error} disabled={!ok || !reason.trim()} onClose={onClose}
      onSubmit={() => { void submit(() => financeApi.correct(data.seller._id, { amount: way === "take" ? -value : value, reason: reason.trim(), corrections: data.balance.corrections }), onSaved); }}>
      <RadioList label="What should happen?" value={way} onChange={setWay} disabled={busy} choices={[{ value: "add", label: "Add money", hint: "GreenFarm owes the seller more" }, { value: "take", label: "Take money back", hint: "The seller was paid too much" }]} />
      <NumberField label="Amount" unit="GHS" value={amount} onChange={setAmount} disabled={busy} invalid={!!amount.trim() && !ok} />
      <TextField label="Reason" value={reason} onChange={setReason} lines={2} disabled={busy} placeholder="e.g. Order D67DAC12 was counted with the old price" hint="The seller reads this." />
    </FormDialog>
  );
}

export default function FinanceSeller() {
  const { vendorId = "" } = useParams();
  const { admin } = useAdminAuth();
  const canWrite = adminCan(admin, "finance:write");
  const { data, error, errorStatus, reload } = useResource(`admin-finance-seller:${vendorId}`, () => financeApi.seller(vendorId), vendorId);
  const [dialog, setDialog] = useState<"pay" | "paid" | "cancel" | "correct" | "refuse" | null>(null);
  // What Paystack answered last, kept on the page.
  const [answered, setAnswered] = useState<Payout | null>(null);
  const close = () => setDialog(null);
  const saved = ({ payout }: Answer) => { setDialog(null); setAnswered(payout?.via === "paystack" ? payout : null); reload(); };
  const back = <Link to="/admin/finance/sellers" className={`${ui.button} ${ui.secondary}`}><ArrowLeftIcon aria-hidden="true" /> All sellers</Link>;

  if (!data) {
    if (errorStatus === 404 || errorStatus === 400) return <EmptyState icon={HandCoinsIcon} title="Seller not found" action={back} />;
    return error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading this seller's money" />;
  }
  const { seller, balance, next, details, payoutsOpen, request } = data;
  const sending = data.payouts.find((payout) => payout.status === "sending");
  // The first thing in the way of a payment, in the order staff can do something about it.
  const blocked = !payoutsOpen ? "Paying sellers is closed. The Super Admin opens it in Tax & money settings."
    : sending ? null
    : next.amount <= 0 ? (next.corrections.length ? "Refunds and corrections use up everything that is ready. New orders have to cover them first." : "Nothing can be paid yet.")
    : !details ? `${seller.name} hasn't said where the money should go. They add it on their Earnings page.` : null;

  return (
    <>
      <PageHeader title={seller.name} description="Money from goods that were delivered and paid, after GreenFarm's percentage." actions={<>{back}{canWrite && <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setDialog("correct")}><ScaleIcon aria-hidden="true" /> Correct a mistake</button>}</>} />
      <section className={ui.statGrid} aria-label="This seller's money">
        <StatCard label="Can be paid" icon={HandCoinsIcon} value={money(balance.available)} note={`${plural(balance.ready.orders, "order")}${balance.payBy ? `, pay by ${date(balance.payBy)}` : ""}`} {...(balance.late && { tone: "warning" as const })} />
        <StatCard label="In the waiting days" icon={ClockIcon} value={money(balance.holding.amount)} note={`${plural(data.holdDays, "day")} after the customer paid`} />
        <StatCard label="Not with GreenFarm yet" icon={BanknoteIcon} tone="warning" value={money(balance.waiting.amount)} note={plural(balance.waiting.orders, "order")} />
      </section>
      {answered?.status === "cancelled" && <Notice tone="error">{money(answered.amount)} was not sent, so it can be paid again. {answered.cancelReason}</Notice>}
      {answered?.status === "paid" && <Notice tone="info">Paystack sent {money(answered.amount)}. The seller was told.</Notice>}
      {balance.late && <Notice>This money should have been sent by {date(balance.payBy!)}. The seller agreement promises it.</Notice>}
      {request && !sending && <Panel title={`${seller.name} asked for ${money(request.amount)}`} description={`On ${date(request.at, true)}. Check the account below, then pay.`} actions={<Badge tone="info">Requested</Badge>}>
        <div className={styles.stack16}>
          {next.amount !== request.amount && <Notice tone="info">It is {money(next.amount)} now, because orders or corrections changed since they asked. You pay the new amount.</Notice>}
          {canWrite && <div className={styles.actionBarEnd}>
            <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setDialog("refuse")}>Say no</button>
            {!blocked && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setDialog("pay")}><HandCoinsIcon aria-hidden="true" /> Pay {money(next.amount)}</button>}
          </div>}
        </div>
      </Panel>}
      {sending && <Panel title={`${money(sending.amount)} ${sending.waitsForApproval ? "waits for approval" : "is being sent"}`}
        description={`Started ${date(sending.createdAt, true)} by ${sending.startedBy}, for ${plural(sending.orders.length, "order")}.${sending.approvedBy ? ` Approved by ${sending.approvedBy}.` : ""}`}
        actions={sending.waitsForApproval ? <Badge tone="warning">Waits for approval</Badge> : <Badge tone="info">Being sent</Badge>}>
        <div className={styles.stack16}>
          <Where to={sending.to} />
          {sending.waitsForApproval ? <ApprovalPanel payout={sending} canWrite={canWrite} onCancel={() => setDialog("cancel")} onSaved={saved}
            canApprove={canWrite && !!admin && admin.email.trim().toLowerCase() !== sending.startedBy.trim().toLowerCase()} />
          : sending.via === "paystack" ? <PaystackPayment payout={sending} canWrite={canWrite} onSaved={saved} /> : <>
            <Notice tone="info">Send the money from GreenFarm's account, then record the transaction ID here. Don't send it twice: if you are not sure, check GreenFarm's statement first.</Notice>
            {canWrite && <div className={styles.actionBarEnd}>
              <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setDialog("cancel")}>It wasn't sent</button>
              <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setDialog("paid")}><CheckIcon aria-hidden="true" /> I sent the money</button>
            </div>}
          </>}
        </div>
      </Panel>}
      <div className={styles.mainGrid}>
        <Panel flush title="The next payment" description={next.more ? `The oldest ${next.orders.length} orders. The rest can be paid after this.` : "Orders whose money GreenFarm has, after the waiting days."}
          actions={canWrite && !sending && !blocked && !request && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setDialog("pay")}><HandCoinsIcon aria-hidden="true" /> Pay {money(next.amount)}</button>}>
          {blocked && <div style={{ padding: "12px 20px" }}><Notice tone="info">{blocked}</Notice></div>}
          <DataTable label="Orders in the next payment" columns={orderColumns(false)} rows={next.orders} rowKey={(order) => order._id} empty={{ icon: HandCoinsIcon, title: "No orders ready" }} />
          <dl className={styles.totals}>
            {next.corrections.map((entry) => <div key={entry._id}><dt>{entry.note}</dt><dd>{signed(entry.amount)}</dd></div>)}
            <div className={styles.totalRow}><dt>To pay</dt><dd>{next.amount < 0 ? signed(next.amount) : money(next.amount)}</dd></div>
          </dl>
        </Panel>
        <Panel title="Where the money goes" description="The seller sets this themselves, with their password.">
          {details ? <div className={styles.stack16}><Where to={details} />{details.changedRecently && <Notice tone="warning">Changed on {date(details.changedAt, true)}. Phone the seller before you send money.</Notice>}</div> : <p className={ui.hint} style={{ margin: 0 }}>Not added yet.</p>}
        </Panel>
      </div>
      {data.later.length > 0 && <Panel flush title="Coming later" description="Delivered orders that can't be paid yet.">
        <DataTable label="Orders that can't be paid yet" columns={orderColumns(true)} rows={data.later} rowKey={(order) => order._id} empty={{ title: "Nothing" }} />
      </Panel>}
      <Panel flush title="Payments" description="The latest 20.">
        <DataTable label="Payments to this seller" columns={payoutColumns(false)} rows={data.payouts} rowKey={(payout) => payout._id} empty={{ icon: HandCoinsIcon, title: "No payments yet" }} />
      </Panel>
      {dialog === "pay" && <PayDialog data={data} onClose={close} onSaved={saved} />}
      {dialog === "refuse" && <RefuseDialog data={data} onClose={close} onSaved={saved} />}
      {dialog === "correct" && <CorrectDialog data={data} onClose={close} onSaved={saved} />}
      {(dialog === "paid" || dialog === "cancel") && sending && <FinishDialog payout={sending} cancel={dialog === "cancel"} onClose={close} onSaved={saved} />}
    </>
  );
}
