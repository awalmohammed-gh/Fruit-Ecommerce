import { useAdminPreferences } from "../../../context/AdminPreferencesContext";
import { DEFAULT_ADMIN_PREFERENCES } from "../../../frontApisRoute/adminSettings";

// Saved to the admin's account (Settings → General), so the dashboard and low-stock notices use the same limit.
export const DEFAULT_LOW_STOCK = DEFAULT_ADMIN_PREFERENCES.lowStockThreshold;
export const MAX_LOW_STOCK = 100000;

export function useLowStockThreshold() {
  return useAdminPreferences().preferences.lowStockThreshold;
}
