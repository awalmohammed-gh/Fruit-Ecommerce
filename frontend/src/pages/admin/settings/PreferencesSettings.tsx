/**
 * PreferencesSettings: Settings → Preferences: the operator's own workspace preferences: appearance (light, dark or the
 * system's), sidebar, table density, page size, low-stock limit, date, time and currency display.
 * Module: pages/admin/settings. Props: onDirty (reports unsaved changes to SettingsPage). They belong to the signed-in
 * operator only (AdminPreferencesContext) and change presentation, never access.
 */
import type { FormEvent } from "react";
import { PaletteIcon, LayoutDashboardIcon, CalendarClockIcon, PackageIcon } from "lucide-react";
import { SaveBar } from "./fields";
import Panel from "../../../components/admin/Panel";
import toast from "../../../components/toast/toast";
import { DEFAULT_LOW_STOCK, MAX_LOW_STOCK } from "../lib/settings";
import type { ReportDirty } from "./SettingsPage";
import { usePreferencesDraft } from "./usePreferencesDraft";
import ui from "../../../components/admin/ui.module.css";
import s from "./settings.module.css";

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

export default function PreferencesSettings({ onDirty }: { onDirty: ReportDirty }) {
  const { draft, change, dirty, saving, save, discard } = usePreferencesDraft("preferences", onDirty);

  const field = (key: SelectKey, label: string, hint?: string) => <div className={ui.field}>
    <label className={ui.label} htmlFor={`preference-${key}`}>{label}</label>
    <select id={`preference-${key}`} className={ui.select} value={draft[key]} disabled={saving} onChange={(event) => change({ [key]: key === "pageSize" ? Number(event.target.value) : event.target.value })}>{OPTIONS[key].map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
    {hint && <p className={ui.hint}>{hint}</p>}
  </div>;

  const check = () => {
    const limit = draft.lowStockThreshold;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LOW_STOCK) return void toast.error(`The low-stock limit must be a whole number from 1 to ${MAX_LOW_STOCK}`);
    void save("Preferences saved successfully");
  };

  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); check(); };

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
          value={draft.lowStockThreshold || ""} onChange={(event) => change({ lowStockThreshold: Number(event.target.value) })} />
        <p className={ui.hint}>Products with fewer units are flagged. Default {DEFAULT_LOW_STOCK}.</p>
      </div>
    </Panel>
    <Panel icon={CalendarClockIcon} title="Date, time & currency" description="Display preferences for your account. Store currency stays Ghana cedis.">
      <div className={ui.formGrid}>{field("dateFormat", "Date format")}{field("timeFormat", "Time format")}{field("currencyDisplay", "Currency display", "Changes presentation only, never prices or currency.")}</div>
    </Panel>
    <SaveBar dirty={dirty} saving={saving} onSave={check} onDiscard={discard} label="Save preferences" note="Preferences are saved to your own account." />
  </form>;
}
