/**
 * Admin preferences context: theme, sidebar, table density, page size and formatting for the signed-in operator.
 * Module: admin workspace. Depends on adminSettingsApi (GET/PATCH the operator's own preferences) and useAdminTheme.
 * Provided by AdminLayout. useAdminPreferences throws outside the provider; useOptionalAdminPreferences returns null
 * there, for components shared with the seller workspace. Preferences change presentation only, never access.
 *
 * Data isolation (Phase 15): the preferences belong to one operator. When another administrator signs in while the
 * workspace stays open, the previous operator's theme, density and formats are dropped at once and the workspace
 * waits for the new operator's own.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { adminSettingsApi, DEFAULT_ADMIN_PREFERENCES, type AdminPreferences } from "../frontApisRoute/adminSettings";
import { useAdminAuth } from "./AdminAuthContext";
import { configureAdminFormatting } from "../pages/admin/lib/format";
import { useAdminTheme } from "../hooks/useAdminTheme";
import { errorMessage } from "../components/toast/toast";
import "../pages/admin/adminTheme.css";

interface PreferencesContext {
  preferences: AdminPreferences;
  theme: "light" | "dark";
  loading: boolean;
  error: string | null;
  retry: () => void;
  /** Saves only the preferences given, e.g. just the low-stock limit. */
  save: (preferences: Partial<AdminPreferences>) => Promise<void>;
}
const Context = createContext<PreferencesContext | null>(null);

/** The backend owns personal preferences. This provider applies them only inside the admin workspace. */
export function AdminPreferencesProvider({ children }: { children: ReactNode }) {
  const { admin } = useAdminAuth();
  const [preferences, setPreferences] = useState(DEFAULT_ADMIN_PREFERENCES);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const theme = useAdminTheme(preferences.appearance);

  // Reset during render (not in an effect), so not even one frame shows the previous operator's preferences.
  const operator = admin?.email ?? null;
  const [loadedFor, setLoadedFor] = useState(operator);
  if (loadedFor !== operator) {
    setLoadedFor(operator);
    setPreferences(DEFAULT_ADMIN_PREFERENCES);
    setError(null);
    setLoading(true);
  }

  useEffect(() => {
    let active = true;
    adminSettingsApi.preferences().then((result) => {
      if (!active) return;
      configureAdminFormatting(result.preferences);
      setPreferences(result.preferences);
      setError(null);
    }).catch((failure: unknown) => {
      if (active) setError(errorMessage(failure, "Unable to load preferences"));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; configureAdminFormatting(DEFAULT_ADMIN_PREFERENCES); };
  }, [operator, attempt]);

  const save = async (draft: Partial<AdminPreferences>) => {
    const result = await adminSettingsApi.savePreferences(draft);
    configureAdminFormatting(result.preferences);
    setPreferences(result.preferences);
    setError(null);
  };
  return <Context.Provider value={{ preferences, theme, loading, error, retry: () => { setLoading(true); setAttempt((value) => value + 1); }, save }}>{children}</Context.Provider>;
}

/** For components shared with the seller workspace, which has no admin preferences: null outside the admin area. */
// eslint-disable-next-line react-refresh/only-export-components
export function useOptionalAdminPreferences() {
  return useContext(Context);
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAdminPreferences() {
  const context = useContext(Context);
  if (!context) throw new Error("Admin preferences need their provider");
  return context;
}
