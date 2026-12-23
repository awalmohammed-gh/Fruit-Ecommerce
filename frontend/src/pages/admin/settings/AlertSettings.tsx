/**
 * AlertSettings: Settings → Notifications Settings: which notices appear in the operator's own bell, and push
 * notifications on this device. Module: pages/admin/settings. Props: onDirty (reports unsaved changes to SettingsPage).
 * The bell choices are saved with Save; the device part (PushSettings) saves each choice as it is made. Messages to
 * customers are sent from the Notifications page instead (AdminNotifications.tsx, settings/NotificationSettings.tsx).
 */
import { lazy, Suspense } from "react";
import { BellIcon } from "lucide-react";
import { SaveBar } from "./fields";
import Panel from "../../../components/admin/Panel";
import type { AdminNotificationPreferences } from "../../../frontApisRoute/adminSettings";
import type { ReportDirty } from "./SettingsPage";
import { usePreferencesDraft } from "./usePreferencesDraft";
import ui from "../../../components/admin/ui.module.css";
import s from "./settings.module.css";

// Only downloaded with this tab.
const PushSettings = lazy(() => import("../../../components/notifications/PushSettings"));

const ALERTS: { key: keyof AdminNotificationPreferences; label: string; hint: string }[] = [
  { key: "newOrders", label: "New orders", hint: "When a customer places an order" },
  { key: "lowStock", label: "Low stock", hint: "When a product drops below your low-stock limit or sells out" },
  { key: "deliveryApplications", label: "New delivery applications", hint: "When someone applies to deliver for GreenFarm" },
  { key: "failedDeliveries", label: "Failed deliveries", hint: "When a delivery fails or a partner declines it" },
  { key: "systemAlerts", label: "Important system alerts", hint: "Sign-ins, lockouts, password changes and automatic cancellations" },
];

export default function AlertSettings({ onDirty }: { onDirty: ReportDirty }) {
  const { draft, change, dirty, saving, save, discard } = usePreferencesDraft("alerts", onDirty);
  return <div className={s.stack}>
    <Panel icon={BellIcon} title="Notification bell" description="Choose which notices appear in your notification bell.">
      <fieldset className={s.notificationOptions}>
        <legend className="sr-only">Show these notices in my notification bell</legend>
        {ALERTS.map((alert) => <label key={alert.key}>
          <input type="checkbox" checked={draft.notifications[alert.key]} disabled={saving}
            onChange={(event) => change({ notifications: { ...draft.notifications, [alert.key]: event.target.checked } })} />
          {alert.label}<span>{alert.hint}</span>
        </label>)}
      </fieldset>
      <p className={ui.hint}>Turned-off notices are hidden from your bell, not deleted: turn one back on to see what arrived in the meantime. Dashboard counts are unaffected.</p>
    </Panel>
    <SaveBar dirty={dirty} saving={saving} onSave={() => void save("Notification settings saved")} onDiscard={discard} label="Save notifications" note="Saved to your own account." />
    <Panel>
      <Suspense fallback={null}><PushSettings account="admin" group="admin" /></Suspense>
    </Panel>
  </div>;
}
