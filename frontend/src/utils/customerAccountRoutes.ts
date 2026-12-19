/**
 * The sections of the customer's Account settings (profile, account, security, preferences, notifications, help),
 * with their keys, labels and descriptions. Module: utils; used by App.tsx (one route each), CustomerAccountLayout
 * (the menu) and SeoManager.
 */
export const settingsSections = [
  { key: 'profile', label: 'Profile', description: 'Your personal details and profile photo.' },
  { key: 'account', label: 'Account', description: 'Your GreenFarm account details.' },
  { key: 'security', label: 'Security', description: 'Manage your password and sign-in sessions.' },
  { key: 'preferences', label: 'Preferences', description: 'Choose how products are sorted when you shop.' },
  { key: 'notifications', label: 'Notifications', description: 'Choose which updates you receive.' },
  { key: 'help', label: 'Help & support', description: 'Get in touch with the GreenFarm team.' },
] as const;

export type SettingsSection = (typeof settingsSections)[number];
