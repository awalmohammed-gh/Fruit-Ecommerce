/**
 * AdminSettings (/admin/settings): the settings of the person signed in, and of the shop. Module: pages/admin.
 * - My account: profile, security, notices and preferences. Everyone has these.
 * - Storefront: what shoppers see. Only with marketplace:manage; the server checks it on every read and save.
 * Each section has its own form in settings/. All storefront sections but the banners edit one saved document, loaded once
 * here. Older addresses open the place their section moved to (lib/settingsPages.ts).
 */
import { useCallback } from "react";
import { Navigate, useLocation, useSearchParams } from "react-router-dom";
import {
  BellIcon, ImageIcon, ImagesIcon, LayoutTemplateIcon, MegaphoneIcon, SearchIcon, SettingsIcon, ShieldCheckIcon, SlidersHorizontalIcon, StoreIcon, UserRoundIcon,
} from "lucide-react";
import Panel from "../../components/admin/Panel";
import { ErrorState, LoadingState } from "../../components/admin/States";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useAdminPreferences } from "../../context/AdminPreferencesContext";
import { adminCan } from "../../frontApisRoute/auth";
import { contentAdminApi, type SiteContent } from "../../frontApisRoute/content";
import { useResource } from "../../hooks/useResource";
import { settingsMovedTo, type StorefrontSection } from "./lib/settingsPages";
import AdvertSettings from "./settings/AdvertSettings";
import AlertSettings from "./settings/AlertSettings";
import BannerSettings from "./settings/BannerSettings";
import HeroSettings from "./settings/HeroSettings";
import HomepageSettings from "./settings/HomepageSettings";
import PreferencesSettings from "./settings/PreferencesSettings";
import ProfileSettings from "./settings/ProfileSettings";
import SecuritySettings from "./settings/SecuritySettings";
import SeoSettings from "./settings/SeoSettings";
import SettingsPage, { type ReportDirty, type SettingsGroup } from "./settings/SettingsPage";
import StoreSettings from "./settings/StoreSettings";

type Section = "profile" | "security" | "alerts" | "preferences" | StorefrontSection;

const ACCOUNT: SettingsGroup<Section> = {
  title: "My account",
  sections: [
    { id: "profile", label: "Profile information", icon: UserRoundIcon, description: "Your photo, name and phone number." },
    { id: "security", label: "Security", icon: ShieldCheckIcon, description: "Your password and second sign-in step." },
    // Not "notifications": that old address opens the page for messages to customers.
    { id: "alerts", label: "Notifications Settings", icon: BellIcon, description: "Which notices you get, in the bell and on this device." },
    { id: "preferences", label: "Preferences", icon: SlidersHorizontalIcon, description: "Your working preferences, saved to your own account." },
  ],
};
const STOREFRONT: SettingsGroup<Section> = {
  title: "Storefront",
  sections: [
    { id: "hero", label: "Hero", icon: ImageIcon, description: "The big pictures at the top of the home page, with their words and buttons." },
    { id: "homepage", label: "Homepage sections", icon: LayoutTemplateIcon, description: "Store highlights, headings, and which product rows the homepage shows." },
    { id: "banners", label: "Banners", icon: ImagesIcon, description: "Picture banners between the rows of the homepage and on product pages, with their dates." },
    { id: "ads", label: "Announcements", icon: MegaphoneIcon, description: "The announcement bar, the invitation to deliver, and the deals strip." },
    { id: "store", label: "Store details", icon: StoreIcon, description: "What shoppers read about the shop and how they can reach you." },
    { id: "seo", label: "Search & sharing", icon: SearchIcon, description: "How the shop appears on Google and when links are shared." },
  ],
};
const EDITORS = { hero: HeroSettings, homepage: HomepageSettings, ads: AdvertSettings, store: StoreSettings, seo: SeoSettings };

export default function AdminSettings() {
  const { admin } = useAdminAuth();
  const preferences = useAdminPreferences();
  const managesStore = adminCan(admin, "marketplace:manage");
  const content = useResource(managesStore ? "admin-content" : null, contentAdminApi.get);
  const { update } = content;
  const onSaved = useCallback((saved: SiteContent) => update(() => ({ content: saved })), [update]);
  const { pathname } = useLocation();
  const moved = settingsMovedTo(pathname, useSearchParams()[0].get("section"));
  if (moved) return <Navigate to={moved} replace />;

  const waiting = (error: string | null, retry: () => void) =>
    <Panel>{error ? <ErrorState message={error} onRetry={retry} /> : <LoadingState label="Loading the settings" />}</Panel>;
  const render = (id: Section, onDirty: ReportDirty) => {
    if (id === "profile") return <ProfileSettings onDirty={onDirty} />;
    if (id === "security") return <SecuritySettings />;
    if (id === "alerts" || id === "preferences") {
      if (preferences.loading || preferences.error) return waiting(preferences.error, preferences.retry);
      return id === "alerts" ? <AlertSettings onDirty={onDirty} /> : <PreferencesSettings onDirty={onDirty} />;
    }
    if (id === "banners") return <BannerSettings />;
    if (!content.data) return waiting(content.error, content.reload);
    const Editor = EDITORS[id];
    return <Editor content={content.data.content} onSaved={onSaved} onDirty={onDirty} />;
  };
  return (
    <SettingsPage icon={SettingsIcon} title="Settings" description={managesStore ? "Your own account, and what shoppers see." : "Your own account and how you like to work."}
      groups={managesStore ? [ACCOUNT, STOREFRONT] : [ACCOUNT]} render={render} />
  );
}
