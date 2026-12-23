/**
 * useBoostSettings: saves the boost settings for the Super Admin. Module: pages/admin (Marketing). Used by AdminBoosts.tsx,
 * which gives it to the two sections that change them (PlatformSettings.tsx, BoostPackages.tsx).
 *
 * The settings are one record, so every save sends all of them with one change, and the version this page showed
 * (seenUpdatedAt). When they were changed meanwhile in another window the server refuses, nothing is overwritten and
 * onStale loads them again. One save at a time (busy), for both sections together.
 * API: boostsApi.saveSettings. The server checks the Super Admin and every value again.
 */
import { useState } from "react";
import toast, { errorMessage } from "../../../components/toast/toast";
import { boostsApi, type BoostSettings, type BoostSettingsInput } from "../../../frontApisRoute/boosts";

type Section = "platform" | "packages";
export interface SettingsSaver {
  busy: boolean;
  /** Why the last save of this section failed, or "". */
  errorIn: (section: Section) => string;
  clearError: () => void;
  /** Saves everything with one change. done: what to say when it worked. Returns whether it was saved. */
  save: (section: Section, change: Partial<BoostSettingsInput>, done: string) => Promise<boolean>;
}

export function useBoostSettings(settings: BoostSettings | undefined, onSaved: (settings: BoostSettings) => void, onStale: () => void): SettingsSaver {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ section: Section; message: string } | null>(null);

  const save: SettingsSaver["save"] = async (section, change, done) => {
    if (busy || !settings) return false;
    setBusy(true);
    setFailed(null);
    try {
      const saved = await boostsApi.saveSettings({
        enabled: settings.enabled, maxPerSeller: settings.maxPerSeller, packages: settings.packages, storePackages: settings.storePackages ?? [],
        seenUpdatedAt: settings.updatedAt ?? null, ...change,
      });
      toast.success(done);
      onSaved(saved.settings);
      return true;
    } catch (failure) {
      setFailed({ section, message: errorMessage(failure, "Unable to save the boost settings") });
      onStale();
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, save, clearError: () => setFailed(null), errorIn: (section) => (failed?.section === section ? failed.message : "") };
}
