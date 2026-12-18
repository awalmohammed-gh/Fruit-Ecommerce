/** Presents personal settings and only the platform configuration sections assigned to the operator. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { ArrowUpRightIcon, BellIcon, ImageIcon, LayoutTemplateIcon, MegaphoneIcon, SearchIcon, SettingsIcon, SlidersHorizontalIcon, StoreIcon, TagIcon, UserRoundIcon, type LucideIcon } from "lucide-react";
import { ErrorState, LoadingState } from "../../components/admin/States";
import Panel from "../../components/admin/Panel";
import { contentAdminApi, type SiteContent } from "../../frontApisRoute/content";
import { useResource } from "../../hooks/useResource";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminCan } from "../../frontApisRoute/auth";
import GeneralSettings from "./settings/GeneralSettings";
import AccountSettings from "./settings/AccountSettings";
import PreferencesSettings from "./settings/PreferencesSettings";
import StoreSettings from "./settings/StoreSettings";
import HeroSettings from "./settings/HeroSettings";
import BannerSettings from "./settings/BannerSettings";
import AdvertSettings from "./settings/AdvertSettings";
import HomepageSettings from "./settings/HomepageSettings";
import SeoSettings from "./settings/SeoSettings";
import NotificationSettings from "./settings/NotificationSettings";
import ui from "../../components/admin/ui.module.css";
import s from "./settings/settings.module.css";

interface Section { id: string; label: string; icon: LucideIcon; description: string }

const SECTIONS: Section[] = [
  { id: "general", label: "General", icon: SettingsIcon, description: "Inventory alerts and your store connection." },
  { id: "account", label: "Account", icon: UserRoundIcon, description: "Your management profile and account security." },
  { id: "preferences", label: "Preferences", icon: SlidersHorizontalIcon, description: "Your working preferences, saved to your own account." },
  { id: "store", label: "Store details", icon: StoreIcon, description: "Manage the information shown to your customers and how they can reach you." },
  { id: "hero", label: "Homepage hero", icon: ImageIcon, description: "Shape the first thing shoppers see. Edit your hero image, message and links." },
  { id: "banners", label: "Promotions", icon: TagIcon, description: "Create and schedule banners for the homepage and product pages." },
  { id: "ads", label: "Announcements", icon: MegaphoneIcon, description: "Manage your announcement bar, delivery partner invitation and deals section." },
  { id: "notifications", label: "Notifications", icon: BellIcon, description: "Send store updates to all customers or everyone with an account." },
  { id: "homepage", label: "Homepage sections", icon: LayoutTemplateIcon, description: "Refine store highlights and the headings throughout your homepage." },
  { id: "seo", label: "Search & sharing", icon: SearchIcon, description: "Control how your store appears on Google and when links are shared." },
];
const SECTION_GROUPS = [
  { label: "My account", ids: ["account", "preferences"] },
  { label: "System", ids: ["general"] },
  { label: "Storefront", ids: ["store", "hero", "homepage", "seo"] },
  { label: "Campaigns", ids: ["banners", "ads", "notifications"] },
];
// Sections that edit the storefront content document (Hero, Store, ...). They stay mounted, so unsaved edits survive switching.
const CONTENT_SECTIONS = { store: StoreSettings, hero: HeroSettings, ads: AdvertSettings, homepage: HomepageSettings, seo: SeoSettings };

export default function AdminSettings() {
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();
  const { admin } = useAdminAuth();
  const allowed = SECTIONS.filter(({ id }) => ["general", "account", "preferences"].includes(id) ||
    adminCan(admin, id === "notifications" ? "notifications:broadcast" : "marketplace:manage"));
  const requested = params.get("section");
  const active = allowed.find((section) => section.id === (hash === "#account" && !requested ? "account" : requested)) ?? allowed[0]!;
  const [opened, setOpened] = useState(() => new Set([active.id]));
  if (!opened.has(active.id)) setOpened(new Set(opened).add(active.id));
  const wasOpened = (id: string) => allowed.some(section => section.id === id) && (opened.has(id) || active.id === id);
  const needsContent = Object.keys(CONTENT_SECTIONS).some(wasOpened);
  const content = useResource(needsContent ? "admin-content" : null, () => contentAdminApi.get());
  const { update } = content;
  const [dirty, setDirty] = useState<Record<string, boolean>>({});

  const reportDirty = useCallback((section: string, value: boolean) => setDirty((previous) => (previous[section] === value ? previous : { ...previous, [section]: value })), []);
  const onSaved = useCallback((next: SiteContent) => update(() => ({ content: next })), [update]);
  const anyDirty = Object.values(dirty).some(Boolean);

  // On narrower screens the section menu scrolls sideways: keep the open section in view (sideways only).
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    const item = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !item || nav.scrollWidth <= nav.clientWidth) return;
    const left = item.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft, right = left + item.offsetWidth;
    if (left < nav.scrollLeft || right > nav.scrollLeft + nav.clientWidth) nav.scrollTo({ left: Math.max(0, left - 24) });
  }, [active.id]);

  // The account menu links directly to the personal Account section.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [hash]);

  // Warn before closing or reloading the tab with unsaved changes.
  useEffect(() => {
    if (!anyDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [anyDirty]);

  const open = (id: string) => {
    setParams(id === "general" ? {} : { section: id });
    window.scrollTo({ top: 0 });
  };

  return (
    <>
      <header className={s.pageHeader}>
        <div className={s.pageTitle}>
          <span className={s.pageIcon} aria-hidden="true"><SettingsIcon /></span>
          <div><h1>Settings</h1><p className={s.pageDescription}>Manage your store configuration and preferences.</p></div>
        </div>
        <a href="/" target="_blank" rel="noreferrer" className={`${ui.button} ${ui.secondary}`}>View store <ArrowUpRightIcon aria-hidden="true" /></a>
      </header>

      <div className={s.layout}>
        <nav ref={navRef} aria-label="Settings sections" className={s.nav}>
          {SECTION_GROUPS.filter(group => allowed.some(section => group.ids.includes(section.id))).map((group) => <div key={group.label} className={s.navGroup}>
            <p className={s.navGroupLabel}>{group.label}</p>
            {allowed.filter((section) => group.ids.includes(section.id)).map((section) => (
            <button key={section.id} type="button" onClick={() => open(section.id)} aria-current={section.id === active.id ? "page" : undefined}
              className={`${s.navItem} ${section.id === active.id ? s.navActive : ""}`}>
              <section.icon aria-hidden="true" />
              {section.label}
              {dirty[section.id] && <><span className={s.navDot} aria-hidden="true" /><span className="sr-only"> (unsaved changes)</span></>}
            </button>
            ))}
          </div>)}
        </nav>
        <div className={s.workspace}>
          <div className={s.sectionHeading}>
            <div><h2>{active.label}</h2><p>{active.description}</p></div>
            {dirty[active.id] && <span className={s.draftLabel} role="status">Unsaved changes</span>}
          </div>
        <div className={s.section} data-settings-section="general" hidden={active.id !== "general"}><GeneralSettings active={active.id === "general"} /></div>
        <div id="account" className={s.section} data-settings-section="account" hidden={active.id !== "account"}><AccountSettings onDirty={reportDirty} /></div>
        <div className={s.section} data-settings-section="preferences" hidden={active.id !== "preferences"}><PreferencesSettings onDirty={reportDirty} /></div>
        <div className={s.section} data-settings-section="banners" hidden={active.id !== "banners"}>{wasOpened("banners") && <BannerSettings />}</div>
        <div className={s.section} data-settings-section="notifications" hidden={active.id !== "notifications"}><NotificationSettings onDirty={reportDirty} /></div>

        {Object.entries(CONTENT_SECTIONS).filter(([id]) => wasOpened(id)).map(([id, Editor]) => (
          <div key={id} className={s.section} data-settings-section={id} hidden={active.id !== id}>
            {content.data
              ? <Editor content={content.data.content} onSaved={onSaved} onDirty={reportDirty} />
              : <Panel>{content.error ? <ErrorState message={content.error} onRetry={content.reload} /> : <LoadingState label="Loading the store content" />}</Panel>}
          </div>
        ))}
        </div>
      </div>
    </>
  );
}
