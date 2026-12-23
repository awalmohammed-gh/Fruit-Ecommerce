/**
 * Brand Payments (/admin/finance/brand-payments, 2026-12-22): money brands pay for their adverts. Module: admin, finance.
 * Money paid online is confirmed by Paystack itself and can't be undone here. Finance confirms any other payment, only
 * after seeing it at the bank or on the phone; the advert can't run before that. The
 * people who prepare adverts can't confirm, and Finance doesn't see the brand's contact details.
 * API: GET /admin/finance/brand-payments (finance:read); confirming and undoing need finance:write.
 */
import { useState } from "react";
import { HandCoinsIcon } from "lucide-react";
import Badge from "../../../components/admin/Badge";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import FormDialog, { NumberField, RadioList, TextField } from "../../../components/admin/FormDialog";
import { Segmented, Toolbar } from "../../../components/admin/Filters";
import PageHeader from "../../../components/admin/PageHeader";
import Panel from "../../../components/admin/Panel";
import ui from "../../../components/admin/ui.module.css";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { adminCan } from "../../../frontApisRoute/auth";
import { brandsApi, CAMPAIGN_STATE, methodName, PAYMENT_METHODS, type PayableCampaign, type PaymentMethod } from "../../../frontApisRoute/brands";
import { useResource } from "../../../hooks/useResource";
import { useSubmit } from "../../../hooks/useSubmit";
import { campaignDays, day, today } from "../lib/brandDays";
import { date, money } from "../lib/format";

interface DialogProps { campaign: PayableCampaign; onClose: () => void; onSaved: () => void }

function ConfirmPayment({ campaign, onClose, onSaved }: DialogProps) {
  const [method, setMethod] = useState<PaymentMethod | "">("");
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState("");
  const [receivedOn, setReceivedOn] = useState(today);
  const { busy, error, submit } = useSubmit("Unable to confirm the payment");
  const wrong = amount !== "" && Number(amount) !== campaign.price;
  return (
    <FormDialog title={`Payment from ${campaign.brand.name}`} submitLabel="Confirm payment" busy={busy} error={error} onClose={onClose}
      disabled={!method || reference.trim().length < 3 || Number(amount) !== campaign.price || !receivedOn}
      description={<>{campaign.name}: <strong>{money(campaign.price)}</strong>. Confirm only after you have seen the money yourself. If its start has passed, it starts now and keeps all its days.</>}
      onSubmit={() => { if (method) void submit(() => brandsApi.confirmPayment(campaign._id, { method, reference: reference.trim(), amount: Number(amount), receivedOn }), () => { onSaved(); onClose(); }); }}>
      <RadioList label="How the money came" value={method} onChange={setMethod} disabled={busy} choices={PAYMENT_METHODS} />
      <TextField label="Payment number" value={reference} onChange={setReference} max={80} disabled={busy} hint="Each number can pay for one campaign only." />
      <NumberField label="Amount received" unit="GHS" value={amount} onChange={setAmount} disabled={busy} invalid={wrong} hint={wrong ? `It must be exactly ${money(campaign.price)}, the agreed price.` : "Type what arrived. It must be the full agreed price."} />
      <div className={ui.field}>
        <label className={ui.label} htmlFor="brand-payment-day">Day the money arrived</label>
        <input id="brand-payment-day" type="date" className={ui.input} value={receivedOn} max={today()} disabled={busy} onChange={(event) => setReceivedOn(event.target.value)} />
      </div>
    </FormDialog>
  );
}

function UndoPayment({ campaign, onClose, onSaved }: DialogProps) {
  const [reason, setReason] = useState("");
  const { busy, error, submit } = useSubmit("Unable to undo the confirmation");
  return (
    <FormDialog danger title="Undo this confirmation?" submitLabel="Undo confirmation" busy={busy} error={error} disabled={reason.trim().length < 5} onClose={onClose}
      description={`Only for a mistake. ${campaign.name} stops until it is paid again. This doesn't send any money back.`}
      onSubmit={() => { void submit(() => brandsApi.undoPayment(campaign._id, reason.trim()), () => { onSaved(); onClose(); }); }}>
      <TextField label="Reason" value={reason} onChange={setReason} max={200} lines={3} disabled={busy} hint="At least 5 characters. It is kept in the campaign's history." />
    </FormDialog>
  );
}

type Show = "waiting" | "paid";
export default function FinanceBrandPayments() {
  const { admin } = useAdminAuth();
  const canWrite = adminCan(admin, "finance:write");
  const [show, setShow] = useState<Show>("waiting");
  const [dialog, setDialog] = useState<{ kind: "confirm" | "undo"; campaign: PayableCampaign } | null>(null);
  const list = useResource("admin-brand-payments", brandsApi.payments);
  // An advert that ended unpaid never ran, so there is nothing to collect for it.
  const rows = list.data?.campaigns.filter((row) => show === "paid" ? !!row.payment : !row.payment && row.state !== "ended") ?? null;
  const columns: Column<PayableCampaign>[] = [
    { key: "campaign", header: "Brand", primary: true, render: (row) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{row.brand.name}</span><span className={ui.cellSecondary}>{row.name}</span></div> },
    { key: "price", header: "Agreed price", align: "right", render: (row) => <strong className={ui.num}>{money(row.price)}</strong> },
    { key: "days", header: "Runs", render: (row) => <span className={ui.cellSecondary}>{campaignDays(row)}</span> },
    ...(show === "paid" ? [{ key: "payment", header: "Payment", render: (row: PayableCampaign) => row.payment && <div className={ui.cellStack}>
      <span>{methodName(row.payment.method)}, {day(row.payment.receivedOn)}</span><span className={`${ui.cellSecondary} ${ui.mono}`}>{row.payment.reference}</span>
      <span className={ui.cellSecondary}>Confirmed by {row.payment.confirmedBy}, {date(row.payment.confirmedAt, true)}</span></div> }] : []),
    { key: "state", header: "Status", render: (row) => <Badge tone={CAMPAIGN_STATE[row.state].tone}>{CAMPAIGN_STATE[row.state].label}</Badge> },
    { key: "actions", header: "", align: "right", render: (row) => canWrite && row.payment?.method !== "paystack" && (row.payment
      ? <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setDialog({ kind: "undo", campaign: row })}>Undo</button>
      : <button type="button" className={`${ui.button} ${ui.primary} ${ui.small}`} onClick={() => setDialog({ kind: "confirm", campaign: row })}>Confirm payment</button>) },
  ];
  const close = { onClose: () => setDialog(null), onSaved: list.reload };
  return (
    <>
      <PageHeader title="Brand Payments" description="Online payments confirm themselves. If a brand pays by bank, cheque, cash or straight to your mobile money, confirm it here and its advert can run." />
      <Panel flush>
        <Toolbar><Segmented label="Show" value={show} onChange={setShow} options={[{ value: "waiting", label: "Not paid yet" }, { value: "paid", label: "Paid" }]} /></Toolbar>
        <DataTable label="Brand payments" columns={columns} rows={rows} rowKey={(row) => row._id} loading={list.loading} error={list.error} onRetry={list.reload}
          empty={{ icon: HandCoinsIcon, title: show === "waiting" ? "Nobody has to pay now" : "No payments yet", text: show === "waiting" ? "Approved adverts waiting for money appear here." : undefined }} />
      </Panel>
      {dialog?.kind === "confirm" && <ConfirmPayment campaign={dialog.campaign} {...close} />}
      {dialog?.kind === "undo" && <UndoPayment campaign={dialog.campaign} {...close} />}
    </>
  );
}
