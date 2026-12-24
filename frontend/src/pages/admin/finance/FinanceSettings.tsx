/**
 * Tax and money settings (/admin/finance/settings). Module: admin, finance.
 * The rules behind every new order: tax on or off and its percentage, the rider's part of the delivery fee, the day
 * GreenFarm starts keeping its percentage, and whether and when sellers are paid.
 *
 * Props: none. State: the form, kept as typed. Only the Super Admin may save (the server checks too); other finance
 * staff see the same page read-only. Starting the percentage or opening payments tells every seller, so it asks first.
 * Orders already placed never change: each one keeps the rules it was placed under.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { BellIcon, LoaderCircleIcon, SaveIcon } from "lucide-react";
import PageHeader from "../../../components/admin/PageHeader";
import Panel from "../../../components/admin/Panel";
import Badge from "../../../components/admin/Badge";
import { ConfirmDialog } from "../../../components/admin/Modal";
import { NumberField } from "../../../components/admin/FormDialog";
import { ErrorState, LoadingState, Notice } from "../../../components/admin/States";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { financeApi, type AgreementProgress, type FinanceRules, type FinanceSettings as Settings } from "../../../frontApisRoute/finance";
import { useResource } from "../../../hooks/useResource";
import { useSubmit } from "../../../hooks/useSubmit";
import { percentText, readPercent } from "../../../utils/commission";
import { date, money, plural } from "../lib/format";
import ChangeHistory from "./ChangeHistory";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

const describe = (rules: FinanceRules) => [
  rules.taxEnabled ? `tax ${percentText(rules.taxRate)}` : "tax off", `rider gets ${percentText(rules.riderShare)} of delivery`,
  rules.commissionStartsAt ? `percentages from ${date(rules.commissionStartsAt)}` : "percentages off", rules.payoutsOpen ? `paying sellers after ${plural(rules.holdDays, "day")}` : "paying sellers off",
  ...(rules.paystackPayouts ? ["Paystack can send"] : []),
].join(", ");
const dayOf = (value: string | null) => value?.slice(0, 10) ?? "";

interface SwitchProps { title: string; text: string; checked: boolean; onChange: (checked: boolean) => void }
const Switch = ({ title, text, checked, onChange }: SwitchProps) => (
  <label className={ui.switchRow}>
    <span className={ui.cellStack}><span className={ui.cellPrimary}>{title}</span><span className={ui.cellSecondary}>{text}</span></span>
    <input type="checkbox" role="switch" className={ui.switch} checked={checked} onChange={(event) => onChange(event.target.checked)} />
  </label>
);

/** Who accepted the seller agreement as it reads now, and a reminder for the others. Props: progress; canWrite shows the button. */
function Agreements({ progress, canWrite }: { progress: AgreementProgress; canWrite: boolean }) {
  const { sellers, accepted, waiting } = progress, missing = sellers - accepted;
  const [sent, setSent] = useState(false);
  const { busy, error, submit } = useSubmit("Unable to remind the sellers");
  return (
    <Panel title="The seller agreement" description="It says how sellers' money is kept, when they are paid, and what GreenFarm's percentage is."
      actions={<Badge tone={missing ? "warning" : "success"}>{accepted} of {sellers} accepted</Badge>}>
      <div className={styles.stack16}>
        {missing > 0 ? <p className={ui.hint} style={{ margin: 0 }}>Not accepted yet: {waiting.map((seller) => seller.name).join(", ")}{missing > waiting.length && ` and ${missing - waiting.length} more`}. They can still sell. Ask them before GreenFarm keeps a percentage.</p>
          : <p className={ui.hint} style={{ margin: 0 }}>Every seller on GreenFarm accepted the current wording.</p>}
        {error && <Notice tone="error">{error}</Notice>}
        <div className={styles.inlineStatus}>
          {canWrite && missing > 0 && <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy || sent} onClick={() => { void submit(financeApi.remindAgreements, () => setSent(true)); }}><BellIcon aria-hidden="true" /> {sent ? "Sellers were asked" : "Ask them to accept"}</button>}
          <Link to="/sell/terms" target="_blank" rel="noopener" className={styles.textLink}>Read the seller terms</Link>
        </div>
      </div>
    </Panel>
  );
}

function SettingsForm({ settings, missing, canWrite, onSaved }: { settings: Settings; missing: number; canWrite: boolean; onSaved: () => void }) {
  const [taxEnabled, setTaxEnabled] = useState(settings.taxEnabled);
  const [tax, setTax] = useState(String(settings.taxRate));
  const [rider, setRider] = useState(String(settings.riderShare));
  const [percentages, setPercentages] = useState(!!settings.commissionStartsAt);
  const [start, setStart] = useState(dayOf(settings.commissionStartsAt));
  const [payoutsOpen, setPayoutsOpen] = useState(settings.payoutsOpen);
  const [paystackPayouts, setPaystackPayouts] = useState(settings.paystackPayouts);
  const [hold, setHold] = useState(String(settings.holdDays));
  const [asking, setAsking] = useState(false);
  const { busy, error, submit } = useSubmit("Unable to save these settings");

  const taxRate = readPercent(tax, 50), riderShare = readPercent(rider, 100);
  const holdDays = /^\d{1,2}$/.test(hold.trim()) && Number(hold) <= 60 ? Number(hold) : null;
  const from = percentages ? start : "";
  const newStart = from !== dayOf(settings.commissionStartsAt);
  const earliest = settings.earliestStart;
  const startWrong = percentages && (!start || (newStart && start < earliest));
  const changed = taxEnabled !== settings.taxEnabled || taxRate !== settings.taxRate || riderShare !== settings.riderShare || newStart || payoutsOpen !== settings.payoutsOpen || paystackPayouts !== settings.paystackPayouts || holdDays !== settings.holdDays;
  const ready = changed && taxRate !== null && riderShare !== null && holdDays !== null && !startWrong;
  // Both of these send a message to every seller.
  const opening = payoutsOpen && !settings.payoutsOpen;
  const save = () => {
    if (taxRate === null || riderShare === null || holdDays === null) return;
    void submit(() => financeApi.saveSettings({ taxEnabled, taxRate, riderShare, commissionStartsAt: from || null, payoutsOpen, paystackPayouts, holdDays, version: settings.version }), onSaved).finally(() => setAsking(false));
  };

  return (
    <form className={styles.stack16} noValidate onSubmit={(event) => { event.preventDefault(); if (!ready || busy) return; if (newStart || opening) setAsking(true); else save(); }}>
      <fieldset disabled={!canWrite || busy} className={styles.stack16} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <Panel title="Tax" description="Added to the price of goods at checkout. It is never GreenFarm's income." actions={<Badge tone={settings.taxEnabled ? "success" : "neutral"}>{settings.taxEnabled ? `On: ${percentText(settings.taxRate)}` : "Off"}</Badge>}>
          <div className={styles.stack16}>
            <Switch title="Customers pay tax" text="Off: no tax on new orders, and shoppers don't see a tax line" checked={taxEnabled} onChange={setTaxEnabled} />
            <NumberField label="Tax percentage" unit="%" value={tax} onChange={setTax} disabled={!taxEnabled} invalid={taxRate === null} hint={taxEnabled && taxRate !== null ? `From 0 to 50. On goods of ${money(100)} the customer pays ${money(taxRate)} tax.` : "From 0 to 50, with up to two decimals."} />
          </div>
        </Panel>
        <Panel title="Delivery fee" description="How much of the delivery fee goes to the rider who delivers. The rest is GreenFarm's.">
          <NumberField label="The rider's part" unit="%" value={rider} onChange={setRider} invalid={riderShare === null} hint={riderShare === null ? "From 0 to 100." : `Of a delivery fee of ${money(20)}, the rider gets ${money(riderShare * 0.2)} and GreenFarm ${money(20 - riderShare * 0.2)}. When delivery is free there is no fee to share.`} />
        </Panel>
        <Panel title="GreenFarm's percentage" description="When GreenFarm starts keeping a part of sellers' prices. Set how much on the Commission page." actions={<Badge tone={settings.commissionOn ? "success" : settings.commissionStartsAt ? "info" : "neutral"}>{settings.commissionOn ? "On" : settings.commissionStartsAt ? `Starts ${date(settings.commissionStartsAt)}` : "Off"}</Badge>}>
          <div className={styles.stack16}>
            <Switch title="Keep a percentage of sellers' sales" text="Off: sellers receive their full price on new orders" checked={percentages} onChange={setPercentages} />
            {percentages && <div className={ui.field}>
              <label className={ui.label} htmlFor="commission-start">First day</label>
              <input id="commission-start" type="date" className={ui.input} value={start} min={newStart ? earliest : undefined} onChange={(event) => setStart(event.target.value)} aria-invalid={startWrong || undefined} aria-describedby="commission-start-hint" />
              <span id="commission-start-hint" className={ui.hint}>{newStart ? `Sellers get at least ${settings.noticeDays} days' notice, so ${date(`${earliest}T00:00:00.000Z`)} or later. Orders placed before it are never charged.` : "Orders placed before this day are never charged."}</span>
            </div>}
          </div>
        </Panel>
        <Panel title="Paying sellers" description="You decide when each seller gets their money, within 7 days after it is ready: the seller agreement promises that. Nothing is sent until staff press Pay." actions={<Badge tone={settings.payoutsOpen ? "success" : "neutral"}>{settings.payoutsOpen ? "Open" : "Closed"}</Badge>}>
          <div className={styles.stack16}>
            <Switch title="Open payments to sellers" text="Off: the amounts are still worked out here, but nobody can be paid and sellers don't see a balance" checked={payoutsOpen} onChange={setPayoutsOpen} />
            {settings.paystack.ready || settings.paystackPayouts ? <Switch title="Let Paystack send the money" text="Staff still press Pay and type their password. Off: they send it by hand" checked={paystackPayouts} onChange={setPaystackPayouts} />
              : <Notice tone="info">Paystack isn't set up, so staff send the money by hand.</Notice>}
            {paystackPayouts && <Notice tone={settings.paystack.test ? "warning" : "info"}>{settings.paystack.test ? "Your Paystack key is a test key: payments look real here, but no money reaches the seller. Use it only to try this out." : "Only for mobile money accounts. Keep enough money in your Paystack balance; Paystack also takes its fee from there."}</Notice>}
            <NumberField label="Waiting days" unit="days" value={hold} onChange={setHold} invalid={holdDays === null} hint="From 0 to 60. How long after the customer paid before the seller's money can be sent, so there is time for complaints." />
          </div>
        </Panel>
      </fieldset>
      {error && <Notice tone="error">{error}</Notice>}
      {canWrite && <div className={styles.inlineStatus}>
        <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!ready || busy}>{busy ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <SaveIcon aria-hidden="true" />} {busy ? "Saving…" : "Save settings"}</button>
        <span className={ui.hint}>For new orders straight away. Orders already placed don't change.</span>
      </div>}
      <ChangeHistory by={settings.updatedBy} at={settings.updatedAt} history={settings.history} describe={describe} />
      <ConfirmDialog open={asking} tone="primary" busy={busy} onClose={() => setAsking(false)} onConfirm={save} title="Tell every seller?" confirmLabel="Save and tell sellers"
        message={<div className={styles.stack16}>
          {newStart && <p style={{ margin: 0 }}>{from ? <>From <strong>{date(`${from}T00:00:00.000Z`)}</strong> GreenFarm keeps its percentage on new orders. Check the Commission page before this day.{missing > 0 && <> <strong>{plural(missing, "seller")} {missing === 1 ? "hasn't" : "haven't"} accepted the seller agreement yet.</strong></>}</> : "GreenFarm stops keeping a percentage on new orders."}</p>}
          {opening && <p style={{ margin: 0 }}>Sellers will see what they are owed and can say where their money should go. You still pay each one yourself.</p>}
          <p style={{ margin: 0 }}>Every seller gets a notification and an email about this now.</p>
        </div>} />
    </form>
  );
}

export default function FinanceSettings() {
  const { admin } = useAdminAuth();
  const { data, error, reload } = useResource("admin-finance-settings", financeApi.settings);
  // Helps only: the settings work without it.
  const { data: progress } = useResource("admin-seller-agreements", financeApi.agreements);
  const canWrite = admin?.platformRole === "super-admin";
  return (
    <>
      <PageHeader title="Tax & money settings" description="Tax, the rider's part of delivery, GreenFarm's percentage, and when sellers are paid." />
      {!canWrite && <Notice tone="info">You can look at these settings. Only the Super Admin can change them.</Notice>}
      {progress && progress.sellers > 0 && <Agreements progress={progress} canWrite={canWrite} />}
      {data ? <SettingsForm key={data.settings.updatedAt ?? "start"} settings={data.settings} missing={progress ? progress.sellers - progress.accepted : 0} canWrite={canWrite} onSaved={reload} /> : error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading the settings" />}
    </>
  );
}
