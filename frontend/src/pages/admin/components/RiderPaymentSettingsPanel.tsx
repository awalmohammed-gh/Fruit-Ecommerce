/**
 * RiderPaymentSettingsPanel: GreenFarm's mobile money number and how much cash a rider may hold before staff are warned.
 * Module: pages/admin/components; used by AdminRiderCash. Props: settings (from the server), canWrite (only the
 * Super Admin, as customers send money to this number; everyone else reads it), onSaved. State: the form, saving, error.
 * API: PUT /api/admin/delivery/payment-settings, which validates again and keeps who changed what. Without a number,
 * mobile money is never offered to customers or riders.
 */
import { useState, type FormEvent } from "react";
import { LoaderCircleIcon, SaveIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Panel from "../../../components/admin/Panel";
import Badge from "../../../components/admin/Badge";
import { Notice } from "../../../components/admin/States";
import { riderPaymentsApi, type RiderPaymentInput, type RiderPaymentSettings } from "../../../frontApisRoute/riderPayments";
import { date, money } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

const describe = (entry: RiderPaymentInput) => `cash limit ${money(entry.cashLimit)}, ${entry.momoNumber ? `mobile money ${entry.momoNumber} (${entry.momoName})` : "no mobile money"}`;

export default function RiderPaymentSettingsPanel({ settings, canWrite, onSaved }: { settings: RiderPaymentSettings; canWrite: boolean; onSaved: () => void }) {
  const [number, setNumber] = useState(settings.momoNumber);
  const [network, setNetwork] = useState(settings.momoNetwork);
  const [name, setName] = useState(settings.momoName);
  const [limit, setLimit] = useState(String(settings.cashLimit));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const cashLimit = Number(limit);
  const limitOk = limit.trim() !== "" && Number.isFinite(cashLimit) && cashLimit >= 0 && cashLimit <= 100_000 && Math.round(cashLimit * 100) / 100 === cashLimit;
  const offered = number.trim() !== "";
  const missing = !limitOk ? "Enter a cash limit from 0 to 100,000 cedis" : offered && !network ? "Choose the network" : offered && !name.trim() ? "Enter the account name" : "";
  const changed = number.trim() !== settings.momoNumber || (offered && (network !== settings.momoNetwork || name.trim() !== settings.momoName)) || cashLimit !== settings.cashLimit;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || !changed || missing) return;
    setSaving(true);
    setError("");
    try {
      toast.success((await riderPaymentsApi.saveSettings({ cashLimit, momoNumber: number.trim(), momoNetwork: offered ? network : "", momoName: offered ? name.trim() : "", version: settings.version })).message);
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure, "Unable to save the payment settings"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel id="payment-settings" title="Payment settings" description="The mobile money number customers pay at the door, and how much cash a rider may hold."
      actions={<Badge tone={settings.momoNumber ? "success" : "neutral"}>{settings.momoNumber ? "Cash and mobile money" : "Cash only"}</Badge>}>
      <form onSubmit={save} className={styles.stack16}>
        <fieldset disabled={!canWrite || saving} className={styles.stack16} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
          <div className={ui.formGrid}>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="momo-number">GreenFarm's mobile money number</label>
              <input id="momo-number" type="tel" inputMode="tel" maxLength={25} autoComplete="off" className={`${ui.input} ${ui.num}`} value={number} onChange={(event) => setNumber(event.target.value)} placeholder="e.g. 024 400 0111" aria-describedby="momo-number-hint" />
              <span id="momo-number-hint" className={ui.hint}>Use GreenFarm's own number, never a rider's. Leave it empty to take cash only.</span>
            </div>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="momo-name">Account name</label>
              <input id="momo-name" maxLength={80} autoComplete="off" className={ui.input} value={name} disabled={!offered} onChange={(event) => setName(event.target.value)} placeholder="e.g. GreenFarm Ltd" aria-describedby="momo-name-hint" />
              <span id="momo-name-hint" className={ui.hint}>The name customers see before they confirm the payment.</span>
            </div>
          </div>
          <div className={ui.field}>
            <span className={ui.label} id="momo-network-label">Network</span>
            <div className={styles.badgeRow} role="radiogroup" aria-labelledby="momo-network-label">
              {settings.networks.map((entry) => <label key={entry.key} className={styles.choice}>
                <input type="radio" name="momo-network" checked={offered && network === entry.key} disabled={!offered} onChange={() => setNetwork(entry.key)} />{entry.label}
              </label>)}
            </div>
          </div>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="cash-limit">Cash limit for each rider</label>
            <div className={ui.affix} style={{ maxWidth: 260 }}><span className={ui.affixText}>GHS</span>
              <input id="cash-limit" className={`${ui.input} ${ui.num}`} type="number" min={0} max={100000} step="0.01" inputMode="decimal" value={limit} onChange={(event) => setLimit(event.target.value)} aria-describedby="cash-limit-hint" />
            </div>
            <span id="cash-limit-hint" className={ui.hint}>You are warned before giving another order to a rider who holds this much. It never stops an order.</span>
          </div>
        </fieldset>
        {error && <Notice tone="error">{error}</Notice>}
        {!canWrite && <Notice tone="info">Only the Super Admin can change these.</Notice>}
        {canWrite && <div className={styles.inlineStatus} style={{ flexWrap: "wrap" }}>
          <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!changed || saving || !!missing}>
            {saving ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <SaveIcon aria-hidden="true" />} {saving ? "Saving…" : "Save settings"}
          </button>
          <span className={ui.hint}>{(changed && missing) || "Riders and customers see a new number straight away."}</span>
        </div>}
        {settings.history.length > 0 && <details>
          <summary className={ui.hint} style={{ cursor: "pointer" }}>Last changed {date(settings.updatedAt!, true)} by {settings.updatedBy}</summary>
          <ul className={ui.cellStack} style={{ marginTop: 8 }}>{settings.history.slice(0, 10).map((change) => <li key={change.at} className={ui.cellSecondary}>{date(change.at, true)}: {describe(change)} ({change.by})</li>)}</ul>
        </details>}
      </form>
    </Panel>
  );
}
