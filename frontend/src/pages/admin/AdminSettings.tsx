/**
 * AdminSettings (/admin/settings, "My Settings"): the signed-in administrator's own account and working preferences.
 * Module: pages/admin. What shoppers see is edited on Marketing → Storefront (AdminStorefront.tsx); those sections and the
 * notifications form used to be here, so their old addresses open the pages they moved to.
 */
import { Navigate, useSearchParams } from "react-router-dom";
import { SlidersHorizontalIcon, SettingsIcon, UserRoundIcon } from "lucide-react";
import AccountSettings from "./settings/AccountSettings";
import PreferencesSettings from "./settings/PreferencesSettings";
import SettingsPage, { type SettingsSection } from "./settings/SettingsPage";
import { settingsMovedTo } from "./lib/storefront";

const SECTIONS: SettingsSection<"account" | "preferences">[] = [
  { id: "account", label: "Account", icon: UserRoundIcon, description: "Your management profile and account security." },
  { id: "preferences", label: "Preferences", icon: SlidersHorizontalIcon, description: "Your working preferences, saved to your own account." },
];

export default function AdminSettings() {
  const moved = settingsMovedTo(useSearchParams()[0].get("section"));
  if (moved) return <Navigate to={moved} replace />;
  return (
    <SettingsPage icon={SettingsIcon} title="My Settings" description="Your own account and how you like to work." sections={SECTIONS}
      render={(id, onDirty) => id === "account" ? <AccountSettings onDirty={onDirty} /> : <PreferencesSettings onDirty={onDirty} />} />
  );
}
