/**
 * The unsaved changes of one tab with personal preferences (Preferences, Notifications Settings). Module: pages/admin/settings.
 * Only what was changed is kept and sent, so saving one tab never touches what is unsaved in the other or what was
 * changed somewhere else in the meantime. Params: the tab's section id and onDirty.
 */
import { useEffect, useState } from "react";
import toast, { errorMessage } from "../../../components/toast/toast";
import { useAdminPreferences } from "../../../context/AdminPreferencesContext";
import type { AdminPreferences } from "../../../frontApisRoute/adminSettings";
import type { ReportDirty } from "./SettingsPage";

export function usePreferencesDraft(section: string, onDirty: ReportDirty) {
  const { preferences, save: send } = useAdminPreferences();
  const [changes, setChanges] = useState<Partial<AdminPreferences>>({});
  const [saving, setSaving] = useState(false);
  const draft = { ...preferences, ...changes };
  // Choosing the saved value again is not a change.
  const dirty = JSON.stringify(draft) !== JSON.stringify(preferences);
  useEffect(() => onDirty(section, dirty), [section, dirty, onDirty]);

  const save = async (done: string) => {
    if (saving || !dirty) return;
    setSaving(true);
    try { await send(changes); setChanges({}); toast.success(done); }
    catch (failure) { toast.error(errorMessage(failure, "Unable to save your settings")); }
    finally { setSaving(false); }
  };
  return {
    draft, dirty, saving, save,
    change: (patch: Partial<AdminPreferences>) => setChanges((previous) => ({ ...previous, ...patch })),
    discard: () => setChanges({}),
  };
}
