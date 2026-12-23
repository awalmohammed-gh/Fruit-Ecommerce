/**
 * PlatformSettings: whether sellers can buy boosts, and how many product boosts one seller may have at a time.
 * Module: pages/admin (Marketing). Parent: AdminBoosts.tsx, for the Super Admin only.
 * Props: settings, saver (useBoostSettings.ts). State: the number being typed. The switch saves at once, the limit with
 * its button.
 */
import { useState } from "react";
import { SettingsIcon } from "lucide-react";
import { Notice } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import type { BoostSettings } from "../../../frontApisRoute/boosts";
import SectionCard from "./SectionCard";
import type { SettingsSaver } from "./useBoostSettings";
import styles from "./boosts.module.css";

export default function PlatformSettings({ settings, saver }: { settings: BoostSettings; saver: SettingsSaver }) {
  const [limit, setLimit] = useState(String(settings.maxPerSeller));
  const error = saver.errorIn("platform");
  return (
    <SectionCard title="Platform settings" description="How boosts work for every seller. Only you, the Super Admin, can change this." icon={SettingsIcon}>
      {error && <Notice tone="error">{error}</Notice>}
      <div className={styles.settings}>
        <label className={styles.setting}>
          <span className={styles.settingText}><b>Sellers can buy boosts</b><span>Off: nobody can buy one. Boosts already running keep running.</span></span>
          <input type="checkbox" role="switch" className={ui.switch} checked={settings.enabled} disabled={saver.busy}
            onChange={(event) => { const enabled = event.target.checked; void saver.save("platform", { enabled }, enabled ? "Sellers can buy boosts now" : "Boosts are off"); }} />
        </label>
        <form className={styles.setting} onSubmit={(event) => { event.preventDefault(); void saver.save("platform", { maxPerSeller: Number(limit) }, "Limit saved"); }}>
          <label className={styles.settingText} htmlFor="boost-limit"><b>Product boosts one seller may have at a time</b><span>From 1 to 20, running or waiting for payment. A store can have one Store Boost at a time.</span></label>
          <span className={styles.limit}>
            <input id="boost-limit" type="number" className={ui.input} min={1} max={20} step={1} required value={limit} disabled={saver.busy} onChange={(event) => setLimit(event.target.value)} />
            <button type="submit" className={`${ui.button} ${ui.secondary}`} disabled={saver.busy || limit === String(settings.maxPerSeller)}>Save</button>
          </span>
        </form>
      </div>
    </SectionCard>
  );
}
