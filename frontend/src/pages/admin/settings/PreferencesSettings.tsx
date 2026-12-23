/**
 * PreferencesSettings: My Settings → Preferences: the operator's own workspace preferences: appearance (light, dark or the
 * system's), sidebar, table density, page size, low-stock limit, date, time and currency display, and which admin alerts
 * they get.
 * Module: pages/admin/settings. They belong to the signed-in operator only (AdminPreferencesContext) and change
 * presentation, never access.
 */
import { lazy, Suspense, useEffect, useState, type FormEvent } from "react";
import { PaletteIcon, LayoutDashboardIcon, CalendarClockIcon, BellIcon, PackageIcon } from "lucide-react";
import { SaveBar } from "./fields";
import Panel from "../../../components/admin/Panel";
import { ErrorState, LoadingState } from "../../../components/admin/States";
import toast, { errorMessage } from "../../../components/toast/toast";
import { useAdminPreferences } from "../../../context/AdminPreferencesContext";
import type { AdminNotificationPreferences, AdminPreferences } from "../../../frontApisRoute/adminSettings";
import { DEFAULT_LOW_STOCK, MAX_LOW_STOCK } from "../lib/settings";
import ui from "../../../components/admin/ui.module.css";
import s from "./settings.module.css";

interface Props { onDirty: (section: string, dirty: boolean) => void }
const OPTIONS = {
  appearance: [{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "System default" }],
  sidebar: [{ value: "expanded", label: "Expanded" }, { value: "collapsed", label: "Collapsed" }],
  tableDensity: [{ value: "comfortable", label: "Comfortable" }, { value: "compact", label: "Compact" }],
  pageSize: [10, 20, 50, 100].map((value) => ({ value: String(value), label: `${value} items` })),
  dateFormat: ["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"].map((value) => ({ value, label: value })),
  timeFormat: [{ value: "12-hour", label: "12-hour" }, { value: "24-hour", label: "24-hour" }],
  currencyDisplay: [{ value: "symbol", label: "Symbol (GH₵)" }, { value: "code", label: "Code (GHS)" }],
};
type SelectKey = keyof typeof OPTIONS;
// Push notifications on this device: only downloaded with these settings.
const PushSettings = lazy(() => import("../../../components/notifications/PushSettings"));

const ALERTS: { key: keyof AdminNotificationPreferences; label: string; hint: string }[] = [
  { key: "newOrders", label: "New orders", hint: "When a customer places an order" },
  { key: "lowStock", label: "Low stock", hint: "When a product drops below your low-stock limit or sells out" },
  { key: "deliveryApplications", label: "New delivery applications", hint: "When someone applies to deliver for GreenFarm" },
  { key: "failedDeliveries", label: "Failed deliveries", hint: "When a delivery fails or a partner declines it" },
  { key: "systemAlerts", label: "Important system alerts", hint: "Sign-in lockouts, password changes and automatic cancellations" },
];

function PreferencesForm({ onDirty }: Props) {
  const { preferences, save } = useAdminPreferences();
  const [draft, setDraft] = useState(preferences);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(preferences);
  useEffect(() => onDirty("preferences", dirty), [dirty, onDirty]);

  const field = (key: SelectKey, label: string, hint?: string) => <div className={ui.field}>
    <label className={ui.label} htmlFor={`preference-${key}`}>{label}</label>
    <select id={`preference-${key}`} className={ui.select} value={draft[key]} disabled={saving} onChange={(event) => {
      const value = key === "pageSize" ? Number(event.target.value) : event.target.value;
      setDraft((previous) => ({ ...previous, [key]: value }) as AdminPreferences);
    }}>{OPTIONS[key].map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
    {hint && <p className={ui.hint}>{hint}</p>}
  </div>;

  const saveDraft = async () => {
    if (saving || !dirty) return;
    const limit = draft.lowStockThreshold;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LOW_STOCK) return void toast.error(`The low-stock limit must be a whole number from 1 to ${MAX_LOW_STOCK}`);
    setSaving(true);
    try { await save(draft); toast.success("Preferences saved successfully"); }
    catch (failure) { toast.error(errorMessage(failure, "Unable to save preferences")); }
    finally { setSaving(false); }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void saveDraft(); };

  return <form onSubmit={submit} className={s.stack}>
    <Panel icon={PaletteIcon} title="Appearance" description="Choose the theme for your management workspace.">
      {field("appearance", "Theme", "System default follows your device’s appearance, including changes while you work. Save to apply your choice.")}
    </Panel>
    <Panel icon={LayoutDashboardIcon} title="Interface" description="Choose how you work with navigation and management lists.">
      <div className={ui.formGrid}>{field("sidebar", "Sidebar")}{field("tableDensity", "Table density")}{field("pageSize", "Default page size", "Applies to paginated management lists.")}</div>
    </Panel>
    <Panel icon={PackageIcon} title="Stock" description="When a product counts as low stock on your dashboard, stock pages and notices.">
      <div className={ui.field}>
        <label className={ui.label} htmlFor="preference-low-stock">Low-stock limit in units</label>
        <input id="preference-low-stock" type="number" min={1} max={MAX_LOW_STOCK} step={1} className={`${ui.input} ${ui.num}`} disabled={saving}
          value={draft.lowStockThreshold || ""} onChange={(event) => setDraft((previous) => ({ ...previous, lowStockThreshold: Number(event.target.value) }))} />
        <p className={ui.hint}>Products with fewer units are flagged. Default {DEFAULT_LOW_STOCK}.</p>
      </div>
    </Panel>
    <Panel icon={CalendarClockIcon} title="Date, time & currency" description="Display preferences for your account. Store currency stays Ghana cedis.">
      <div className={ui.formGrid}>{field("dateFormat", "Date format")}{field("timeFormat", "Time format")}{field("currencyDisplay", "Currency display", "Changes presentation only, never prices or currency.")}</div>
    </Panel>
    <Panel icon={BellIcon} title="Notifications" description="Choose which notices appear in your notification bell.">
      <fieldset className={s.notificationOptions}>
        <legend className="sr-only">Show these notices in my notification bell</legend>
        {ALERTS.map((alert) => <label key={alert.key}>
          <input type="checkbox" checked={draft.notifications[alert.key]} disabled={saving}
            onChange={(event) => setDraft((previous) => ({ ...previous, notifications: { ...previous.notifications, [alert.key]: event.target.checked } }))} />
          {alert.label}<span>{alert.hint}</span>
        </label>)}
      </fieldset>
      <p className={ui.hint}>Turned-off notices are hidden from your bell, not deleted: turn one back on to see what arrived in the meantime. Dashboard counts are unaffected.</p>
      <Suspense fallback={null}><PushSettings account="admin" group="admin" /></Suspense>
    </Panel>
    <SaveBar dirty={dirty} saving={saving} onSave={() => void saveDraft()} onDiscard={() => setDraft(preferences)} label="Save preferences" note="Preferences are saved to your own account." />
  </form>;
}

export default function PreferencesSettings(props: Props) {
  const { preferences, loading, error, retry } = useAdminPreferences();
  if (loading) return <Panel><LoadingState label="Loading your preferences" /></Panel>;
  if (error) return <Panel><ErrorState message={error} onRetry={retry} /></Panel>;
  return <PreferencesForm key={JSON.stringify(preferences)} {...props} />;
}
