/**
 * The low-stock limit: DEFAULT_LOW_STOCK, MAX_LOW_STOCK and useLowStockThreshold (the operator's saved limit, from
 * My Settings → Preferences), so the dashboard, stock pages and low-stock notices use the same number. Module: pages/admin/lib.
 */
import { useAdminPreferences } from "../../../context/AdminPreferencesContext";
import { DEFAULT_ADMIN_PREFERENCES } from "../../../frontApisRoute/adminSettings";

// Saved to the admin's account (My Settings → Preferences), so the dashboard and low-stock notices use the same limit.
export const DEFAULT_LOW_STOCK = DEFAULT_ADMIN_PREFERENCES.lowStockThreshold;
export const MAX_LOW_STOCK = 100000;

export function useLowStockThreshold() {
  return useAdminPreferences().preferences.lowStockThreshold;
}
