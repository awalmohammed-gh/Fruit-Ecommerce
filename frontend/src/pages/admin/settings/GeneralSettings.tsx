/**
 * GeneralSettings: Settings → General: the low-stock limit (saved to the operator's own preferences, so the dashboard
 * and stock pages use it) and a read-only summary of how the store is set up (currency, store service, records, payment on delivery).
 * Module: pages/admin/settings. Props: active (the section is open, so its data loads only then).
 */
import { useState, type FormEvent, type ReactNode } from "react";
import { PackageIcon, ServerIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Panel from "../../../components/admin/Panel";
import Badge from "../../../components/admin/Badge";
import { apiRequest } from "../../../frontApisRoute/client";
import { DEFAULT_LOW_STOCK, MAX_LOW_STOCK, useLowStockThreshold } from "../lib/settings";
import { useAdminPreferences } from "../../../context/AdminPreferencesContext";
import { useResource } from "../../../hooks/useResource";
import { money } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import s from "./settings.module.css";

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className={s.row}>
      <div className={s.rowLabel}><strong>{label}</strong>{hint && <span>{hint}</span>}</div>
      <div className={s.rowValue}>{children}</div>
    </div>
  );
}

// The admin account, how the dashboard flags stock, and how the store is set up.
export default function GeneralSettings({ active }: { active: boolean }) {
  const threshold = useLowStockThreshold();
  const { save } = useAdminPreferences();
  const [draft, setDraft] = useState(String(threshold));
  const [saving, setSaving] = useState(false);
  const [opened, setOpened] = useState(active);
  if (active && !opened) setOpened(true);
  const health = useResource(opened || active ? "health" : null, () => apiRequest<{ status: string }>("/health"));
  const draftValue = Number(draft);
  const draftValid = Number.isInteger(draftValue) && draftValue >= 1 && draftValue <= MAX_LOW_STOCK;

  const saveThreshold = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draftValid || saving) return;
    setSaving(true);
    try {
      await save({ lowStockThreshold: draftValue });
      toast.success(`Low stock now means fewer than ${draftValue} units`);
    } catch (failure) { toast.error(errorMessage(failure, "Unable to save the low-stock limit")); }
    finally { setSaving(false); }
  };

  return (
    <div className={s.generalLayout}>
      <Panel icon={PackageIcon} id="inventory" title="Inventory" description="Controls how stock problems are flagged across the dashboard.">
        <Row label="Low-stock limit" hint={`Products with fewer units are flagged as low stock. Also decides when you get low-stock notifications. Default ${DEFAULT_LOW_STOCK}.`}>
          <form onSubmit={(event) => void saveThreshold(event)} className={s.inlineForm}>
            <input className={`${ui.input} ${ui.num}`} type="number" min={1} max={MAX_LOW_STOCK} step={1} value={draft} disabled={saving} onChange={(event) => setDraft(event.target.value)} aria-label="Low-stock limit in units" aria-invalid={!draftValid} />
            <button type="submit" className={`${ui.button} ${ui.primary} ${ui.small}`} disabled={!draftValid || draftValue === threshold || saving}>{saving ? "Saving…" : "Save"}</button>
          </form>
        </Row>
      </Panel>

      <Panel icon={ServerIcon} id="system" title="Store connection" description="Current service and payment information.">
        <Row label="Currency" hint="Matches the storefront's price formatting.">Ghana cedi (GHS), e.g. {money(1250)}</Row>
        <Row label="Store service">
          {health.loading ? <span className={ui.hint}>Checking…</span> : health.data?.status === "ok" ? <Badge tone="success">Connected</Badge> : <Badge tone="danger">Unreachable</Badge>}
        </Row>
        <Row label="Store records" hint="Products, orders, deliveries, reviews and storefront content.">Saved on the server</Row>
        <Row label="Payments" hint="Card payments need a payment provider, which isn't connected yet. The mobile money number is on Rider Payments.">Pay on delivery</Row>
      </Panel>
    </div>
  );
}
