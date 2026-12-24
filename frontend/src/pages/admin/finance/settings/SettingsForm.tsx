/**
 * The rules themselves: tax, the rider's part of the delivery fee, the percentage's first day, and paying sellers.
 * Module: admin, finance. Nothing is saved until Save settings: every rule goes to the server together, with the version
 * this page was given, so an old page can't undo a newer change. Starting the percentage or opening payments tells every
 * seller, so it asks first. Orders already placed never change.
 *
 * Props: settings; missing (sellers who haven't accepted the agreement); canWrite (the Super Admin; others only look);
 * onSaved. State: the form as typed (lib/moneySettings.ts).
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRightIcon, CalculatorIcon, CalendarClockIcon, InfoIcon, LayersIcon, LoaderCircleIcon, SaveIcon, TruckIcon, WalletIcon } from "lucide-react";
import Badge from "../../../../components/admin/Badge";
import { NumberField } from "../../../../components/admin/FormDialog";
import { ConfirmDialog } from "../../../../components/admin/Modal";
import { Notice } from "../../../../components/admin/States";
import { financeApi, type FinanceRules, type FinanceSettings } from "../../../../frontApisRoute/finance";
import { useSubmit } from "../../../../hooks/useSubmit";
import { percentText } from "../../../../utils/commission";
import { date, money, plural } from "../../lib/format";
import { formOf, MOST_TAX, MOST_WAITING_DAYS, readForm, shareFee, type MoneyForm } from "../../lib/moneySettings";
import ChangeHistory from "../ChangeHistory";
import ui from "../../../../components/admin/ui.module.css";
import { Example, Section, SwitchRow } from "./Section";
import styles from "./settings.module.css";

/** The sums the examples are worked out on. */
const GOODS = 100, FEE = 20;

/** One earlier version of the rules in a sentence, for the history. */
const describe = (rules: FinanceRules) => [
  rules.taxEnabled ? `tax ${percentText(rules.taxRate)}` : "tax off", `rider gets ${percentText(rules.riderShare)} of delivery`,
  rules.commissionStartsAt ? `percentages from ${date(rules.commissionStartsAt)}` : "percentages off", rules.payoutsOpen ? `paying sellers after ${plural(rules.holdDays, "day")}` : "paying sellers off",
  ...(rules.paystackPayouts ? ["Paystack can send"] : []),
].join(", ");

interface SettingsFormProps { settings: FinanceSettings; missing: number; canWrite: boolean; onSaved: () => void }

export default function SettingsForm({ settings, missing, canWrite, onSaved }: SettingsFormProps) {
  const [form, setForm] = useState(() => formOf(settings));
  const [asking, setAsking] = useState(false);
  const { busy, error, submit } = useSubmit("Unable to save these settings");
  const set = (change: Partial<MoneyForm>) => setForm((current) => ({ ...current, ...change }));

  const { taxRate, riderShare, holdDays, start, newStart, startWrong, rules, changed } = readForm(form, settings);
  const opening = form.payoutsOpen && !settings.payoutsOpen;
  const fee = shareFee(FEE, riderShare ?? 0);
  const { paystack, noticeDays, earliestStart } = settings;
  const save = () => {
    if (rules) void submit(() => financeApi.saveSettings({ ...rules, version: settings.version }), onSaved).finally(() => setAsking(false));
  };

  return (
    <form className={styles.form} noValidate onSubmit={(event) => { event.preventDefault(); if (!changed || !rules || busy) return; if (newStart || opening) setAsking(true); else save(); }}>
      <fieldset disabled={!canWrite || busy} className={styles.form}>
        <Section id="tax" icon={CalculatorIcon} title="Tax" text="Added to the price of goods at checkout. It is never GreenFarm's income.">
          <div className={styles.withExample}>
            <div className={styles.stack}>
              <SwitchRow title="Customers pay tax" text="Off: no tax on new orders, and shoppers don't see a tax line." checked={form.taxEnabled} onChange={(taxEnabled) => set({ taxEnabled })} />
              <NumberField label="Tax percentage" unit="%" value={form.tax} onChange={(tax) => set({ tax })} disabled={!form.taxEnabled} invalid={taxRate === null} hint={`From 0 to ${MOST_TAX}, with up to two decimals.`} />
            </div>
            <Example title={form.taxEnabled ? "Example order" : "If tax were on"} rows={[{ label: "Goods", value: money(GOODS) }, { label: `Tax (${percentText(taxRate ?? 0)})`, value: money(taxRate ?? 0) }]}
              total={{ label: "The customer pays", value: money(GOODS + (taxRate ?? 0)) }} />
          </div>
        </Section>

        <Section id="delivery" icon={TruckIcon} title="Delivery fee sharing" text="How much of the delivery fee goes to the rider who delivers. The rest is GreenFarm's.">
          <div className={styles.withExample}>
            <div className={styles.stack}>
              <div className={styles.rider}>
                <NumberField label="The rider's part" unit="%" value={form.rider} onChange={(rider) => set({ rider })} invalid={riderShare === null} />
                <div className={styles.slider}>
                  <input type="range" min={0} max={100} step={1} value={Math.round(riderShare ?? 0)} onChange={(event) => set({ rider: event.target.value })} aria-label="The rider's part, in percent" />
                  <span aria-hidden="true"><span>0%</span><span>50%</span><span>100%</span></span>
                </div>
              </div>
              <span className={ui.hint}>{riderShare === null ? "Enter a percentage from 0 to 100, with up to two decimals." : "When delivery is free there is no fee to share."}</span>
            </div>
            <Example title={`Example: ${money(FEE)} delivery fee`} rows={[{ label: `The rider gets (${percentText(riderShare ?? 0)})`, value: money(fee.rider) }, { label: `GreenFarm keeps (${percentText(100 - (riderShare ?? 0))})`, value: money(fee.greenfarm) }]} />
          </div>
        </Section>

        <Section id="commission" icon={LayersIcon} title="GreenFarm commission" text="When GreenFarm starts keeping a part of sellers' prices."
          side={<Badge tone={settings.commissionOn ? "success" : settings.commissionStartsAt ? "info" : "neutral"}>{settings.commissionOn ? "On" : settings.commissionStartsAt ? `Starts ${date(settings.commissionStartsAt)}` : "Off"}</Badge>}>
          <SwitchRow title="Keep a percentage of sellers' sales" text="Off: sellers receive their full price on new orders." checked={form.percentages} onChange={(percentages) => set({ percentages })} />
          <div className={styles.firstDay}>
            {form.percentages && <div className={ui.field}>
              <label className={ui.label} htmlFor="commission-start">First day</label>
              <input id="commission-start" type="date" className={ui.input} value={form.start} min={newStart ? earliestStart : undefined} onChange={(event) => set({ start: event.target.value })} aria-invalid={startWrong || undefined} aria-describedby="commission-start-hint" />
              <span id="commission-start-hint" className={ui.hint}>{newStart ? `Sellers get at least ${noticeDays} days' notice, so ${date(`${earliestStart}T00:00:00.000Z`)} or later.` : "Orders placed before this day are never charged."}</span>
            </div>}
            <div className={styles.callout}>
              <InfoIcon aria-hidden="true" />
              <p>How much GreenFarm keeps is set on the Commission page.<Link to="/admin/finance/percentages" className={styles.calloutLink}>Go to Commission <ArrowRightIcon aria-hidden="true" /></Link></p>
            </div>
          </div>
        </Section>

        <Section id="payouts" icon={WalletIcon} title="Seller payouts" text="When sellers can get their money, and who sends it. Nothing is sent until staff press Pay."
          side={<Badge tone={settings.payoutsOpen ? "success" : "neutral"}>{settings.payoutsOpen ? "Open" : "Closed"}</Badge>}>
          <SwitchRow title="Open payments to sellers" text="Off: the amounts are still worked out, but nobody can be paid and sellers don't see a balance." checked={form.payoutsOpen} onChange={(payoutsOpen) => set({ payoutsOpen })} />
          <div className={styles.setting} role="radiogroup" aria-labelledby="payout-way">
            <span className={styles.rowText}><b id="payout-way">Who sends the money</b>Staff approve every payment, whichever you choose.</span>
            <div className={styles.ways}>
              <label className={styles.way}>
                <input type="radio" name="payout-way" checked={!form.paystackPayouts} onChange={() => set({ paystackPayouts: false })} />
                <span className={styles.rowText}><b>Staff, by hand</b>They send it from GreenFarm's own mobile money or bank, then record it.</span>
              </label>
              {/* Without a Paystack key it can be switched off, but not on. */}
              <label className={styles.way}>
                <input type="radio" name="payout-way" checked={form.paystackPayouts} disabled={!paystack.ready && !form.paystackPayouts} onChange={() => set({ paystackPayouts: true })} />
                <span className={styles.rowText}><b>Paystack transfer</b>{paystack.ready || form.paystackPayouts ? "Staff press Pay and type their password, and Paystack sends it. Mobile money only." : "Not available yet: Paystack isn't set up."}</span>
              </label>
            </div>
          </div>
          {form.paystackPayouts && <Notice tone={paystack.test ? "warning" : "info"}>{paystack.test ? "Your Paystack key is a test key: payments look real here, but no money reaches the seller. Use it only to try this out."
            : "Keep enough money in your Paystack balance; Paystack also charges a fee for each transfer. Staff can still pay by hand."}</Notice>}
          <div className={`${styles.setting} ${styles.days}`}>
            <NumberField label="Waiting days" unit="days" value={form.hold} onChange={(hold) => set({ hold })} invalid={holdDays === null} hint={`From 0 to ${MOST_WAITING_DAYS}. It leaves time for complaints.`} />
            <div className={styles.callout} aria-live="polite">
              <CalendarClockIcon aria-hidden="true" />
              <p><b>When sellers are paid</b>{holdDays === null ? `Enter a number of days from 0 to ${MOST_WAITING_DAYS}.`
                : `Money is ready ${holdDays ? `${plural(holdDays, "day")} after the customer paid` : "as soon as the customer paid"}, once GreenFarm has it. Then you have 7 days to pay the seller, as the agreement promises.`}</p>
            </div>
          </div>
        </Section>
      </fieldset>

      {error && <Notice tone="error">{error}</Notice>}
      <footer className={styles.saveBar} data-changed={changed || undefined}>
        {canWrite && <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!changed || !rules || busy}>{busy ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <SaveIcon aria-hidden="true" />} {busy ? "Saving…" : "Save settings"}</button>}
        {canWrite && changed && <button type="button" className={`${ui.button} ${ui.ghost}`} disabled={busy} onClick={() => setForm(formOf(settings))}>Undo changes</button>}
        <p>{changed && !rules ? <b>Check the fields marked in red.</b> : <><b>{changed ? "Not saved yet." : "For new orders only."}</b> Orders already placed don't change.</>}</p>
        <ChangeHistory by={settings.updatedBy} at={settings.updatedAt} history={settings.history} describe={describe} />
      </footer>

      <ConfirmDialog open={asking} tone="primary" busy={busy} onClose={() => setAsking(false)} onConfirm={save} title="Tell every seller?" confirmLabel="Save and tell sellers"
        message={<div className={styles.stack}>
          {newStart && <p>{start ? <>From <strong>{date(`${start}T00:00:00.000Z`)}</strong> GreenFarm keeps its percentage on new orders. Check the Commission page before this day.{missing > 0 && <> <strong>{plural(missing, "seller")} {missing === 1 ? "hasn't" : "haven't"} accepted the seller agreement yet.</strong></>}</> : "GreenFarm stops keeping a percentage. Sellers receive their full price on new orders."}</p>}
          {opening && <p>Sellers will see what they are owed and can say where their money should go. Staff still approve each payment.</p>}
          <p>Every seller gets a notification and an email about this now.</p>
        </div>} />
    </form>
  );
}
