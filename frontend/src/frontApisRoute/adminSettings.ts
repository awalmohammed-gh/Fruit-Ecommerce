/** Personal admin settings, including the fresh operator profile returned after rotating a temporary password. */
import { apiRequest } from "./client";
import type { AdminAccount, ProfileInput } from "./auth";

export interface AdminPreferences {
  appearance: "light" | "dark" | "system";
  sidebar: "expanded" | "collapsed";
  tableDensity: "comfortable" | "compact";
  pageSize: 10 | 20 | 50 | 100;
  dateFormat: "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD";
  timeFormat: "12-hour" | "24-hour";
  currencyDisplay: "symbol" | "code";
  /** Products with fewer units count as low stock. */
  lowStockThreshold: number;
  /** Which management notices appear in the bell. */
  notifications: AdminNotificationPreferences;
}

export interface AdminNotificationPreferences {
  newOrders: boolean;
  lowStock: boolean;
  deliveryApplications: boolean;
  failedDeliveries: boolean;
  systemAlerts: boolean;
}

export const DEFAULT_ADMIN_PREFERENCES: AdminPreferences = {
  appearance: "light",
  sidebar: "expanded",
  tableDensity: "comfortable",
  pageSize: 20,
  dateFormat: "DD/MM/YYYY",
  timeFormat: "24-hour",
  currencyDisplay: "symbol",
  lowStockThreshold: 10,
  notifications: { newOrders: true, lowStock: true, deliveryApplications: true, failedDeliveries: true, systemAlerts: true },
};

/** required: this account may only work with the step on, so turning it off closes the dashboard until it is on again. */
export interface TwoStepStatus { on: boolean; backupCodesLeft: number; required: boolean }

export const adminSettingsApi = {
  profile: (input: ProfileInput) =>
    apiRequest<{ admin: AdminAccount; message: string }>(
      "/admin/account/profile",
      { method: "PATCH", body: JSON.stringify(input) },
    ),
  password: (
    currentPassword: string,
    newPassword: string,
    confirmPassword: string,
  ) =>
    apiRequest<{ message: string; admin: AdminAccount }>("/admin/account/password", {
      method: "PATCH",
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
    }),
  /** Opens money changes for ten minutes (components/admin/PasswordPrompt.tsx). */
  confirmPassword: (password: string) =>
    apiRequest<{ confirmed: true }>("/admin/account/confirm-password", { method: "POST", body: JSON.stringify({ password }) }),
  // The second sign-in step (backend/controllers/twoStepController.ts). The key and the backup codes are shown once and
  // kept only in the open page.
  twoStep: () => apiRequest<TwoStepStatus>("/admin/account/two-step"),
  beginTwoStep: (password: string) =>
    apiRequest<{ key: string; link: string }>("/admin/account/two-step/begin", { method: "POST", body: JSON.stringify({ password }) }),
  enableTwoStep: (code: string) =>
    apiRequest<{ backupCodes: string[]; admin: AdminAccount }>("/admin/account/two-step/enable", { method: "POST", body: JSON.stringify({ code }) }),
  disableTwoStep: (password: string, code: string) =>
    apiRequest<TwoStepStatus & { admin: AdminAccount }>("/admin/account/two-step/disable", { method: "POST", body: JSON.stringify({ password, code }) }),
  preferences: () =>
    apiRequest<{ preferences: AdminPreferences }>("/admin/preferences"),
  // Only the preferences given change; the rest stay as saved.
  savePreferences: (preferences: Partial<AdminPreferences>) =>
    apiRequest<{ preferences: AdminPreferences; message: string }>(
      "/admin/preferences",
      { method: "PATCH", body: JSON.stringify(preferences) },
    ),
};
