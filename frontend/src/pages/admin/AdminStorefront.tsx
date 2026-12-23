/**
 * AdminStorefront (/admin/storefront, Marketing → Storefront): everything GreenFarm decides about how the shop looks:
 * the hero, the home page's rows, picture banners, announcements, the shop's details and how it appears on Google.
 * Module: pages/admin. Opens with marketplace:manage (lib/navigation.ts; the server checks it on every save).
 * Each section has its own form in settings/. All but the banners edit one saved document, loaded once here.
 */
import { useCallback } from "react";
import { ImageIcon, ImagesIcon, LayoutTemplateIcon, MegaphoneIcon, PanelTopIcon, SearchIcon, StoreIcon } from "lucide-react";
import Panel from "../../components/admin/Panel";
import { ErrorState, LoadingState } from "../../components/admin/States";
import { contentAdminApi, type SiteContent } from "../../frontApisRoute/content";
import { useResource } from "../../hooks/useResource";
import type { StorefrontSection } from "./lib/storefront";
import AdvertSettings from "./settings/AdvertSettings";
import BannerSettings from "./settings/BannerSettings";
import HeroSettings from "./settings/HeroSettings";
import HomepageSettings from "./settings/HomepageSettings";
import SeoSettings from "./settings/SeoSettings";
import SettingsPage, { type ReportDirty, type SettingsSection } from "./settings/SettingsPage";
import StoreSettings from "./settings/StoreSettings";

const SECTIONS: SettingsSection<StorefrontSection>[] = [
  { id: "hero", label: "Hero", icon: ImageIcon, description: "The big pictures at the top of the home page, with their words and buttons." },
  { id: "homepage", label: "Homepage sections", icon: LayoutTemplateIcon, description: "Store highlights, headings, and which product rows the homepage shows." },
  { id: "banners", label: "Banners", icon: ImagesIcon, description: "Picture banners between the rows of the homepage and on product pages, with their dates." },
  { id: "ads", label: "Announcements", icon: MegaphoneIcon, description: "The announcement bar, the invitation to deliver, and the deals strip." },
  { id: "store", label: "Store details", icon: StoreIcon, description: "What shoppers read about the shop and how they can reach you." },
  { id: "seo", label: "Search & sharing", icon: SearchIcon, description: "How the shop appears on Google and when links are shared." },
];
const EDITORS = { hero: HeroSettings, homepage: HomepageSettings, ads: AdvertSettings, store: StoreSettings, seo: SeoSettings };

export default function AdminStorefront() {
  const { data, error, reload, update } = useResource("admin-content", contentAdminApi.get);
  const onSaved = useCallback((content: SiteContent) => update(() => ({ content })), [update]);
  const render = (id: StorefrontSection, onDirty: ReportDirty) => {
    if (id === "banners") return <BannerSettings />;
    if (!data) return <Panel>{error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading the store content" />}</Panel>;
    const Editor = EDITORS[id];
    return <Editor content={data.content} onSaved={onSaved} onDirty={onDirty} />;
  };
  return <SettingsPage icon={PanelTopIcon} title="Storefront" description="Change what shoppers see. Each section saves on its own." sections={SECTIONS} render={render} />;
}
