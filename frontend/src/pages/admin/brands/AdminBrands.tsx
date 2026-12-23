/**
 * Admin "Brand Advertising" page (/admin/marketplace/brands, 2026-12-22): outside brands that pay for a picture advert.
 * Module: pages/admin (Marketing). Opens with marketplace:manage. At the top
 * a welcome card (BrandHero.tsx) and four figures (BrandStats.tsx), then five tabs, kept in the address (?tab=):
 * - Campaigns (CampaignsTab.tsx): each advert with its pictures, days, price and state;
 * - Brands (BrandsTab.tsx): who they are and how to reach them (private);
 * - Requests (RequestsTab.tsx): what businesses sent from the store's "Advertise your brand" page.
 * - Packages and Settings (PackagesTab.tsx): what brands can choose and for how much, saved by the Super Admin only.
 * Only the Super Admin approves. Paystack confirms money paid online; Finance confirms the rest on its own page
 * (pages/admin/finance/FinanceBrandPayments.tsx).
 * Opening a campaign that has run shows how often it was seen and clicked (AdvertResults.tsx).
 * State: the lists stay here, so counts on the tabs and the campaign form's list of brands always agree. The
 * Super Admin also gets the deleted campaigns, because the money of a paid one still counts in the revenue.
 */
import { useSearchParams } from "react-router-dom";
import { Building2Icon, ClipboardListIcon, LayersIcon, MegaphoneIcon, SettingsIcon } from "lucide-react";
import { ErrorState, LoadingState } from "../../../components/admin/States";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { brandsApi } from "../../../frontApisRoute/brands";
import { useResource } from "../../../hooks/useResource";
import { brandStats } from "../lib/brandStats";
import BrandHero from "./BrandHero";
import BrandStats from "./BrandStats";
import BrandTabs from "./BrandTabs";
import CampaignsTab from "./CampaignsTab";
import BrandsTab from "./BrandsTab";
import PackagesTab from "./PackagesTab";
import RequestsTab from "./RequestsTab";
import styles from "./brandPage.module.css";

const TABS = ["campaigns", "brands", "enquiries", "packages", "settings"] as const;
type Tab = (typeof TABS)[number];

/** The figures and the time filter count back from the moment the list came in. */
const loadCampaigns = async () => ({ ...(await brandsApi.campaigns()), loadedAt: Date.now() });

export default function AdminBrands() {
  const [params, setParams] = useSearchParams();
  const superAdmin = useAdminAuth().admin?.platformRole === "super-admin";
  const tab: Tab = TABS.find((name) => name === params.get("tab")) ?? "campaigns";
  const campaigns = useResource("admin-brand-campaigns", loadCampaigns);
  const brands = useResource("admin-brands", brandsApi.brands);
  const enquiries = useResource("admin-brand-enquiries", brandsApi.enquiries);
  const deleted = useResource(superAdmin ? "admin-brand-campaigns-deleted" : null, brandsApi.deletedCampaigns);
  const reload = () => { campaigns.reload(); brands.reload(); if (superAdmin) deleted.reload(); };
  const settings = useResource("admin-brand-settings", brandsApi.settings);
  const lists = [campaigns, brands, enquiries, settings], failed = lists.find((list) => list.error && !list.data);
  if (failed) return <ErrorState message={failed.error!} onRetry={() => lists.forEach((list) => list.reload())} />;
  if (!campaigns.data || !brands.data || !enquiries.data || !settings.data) return <LoadingState label="Loading brand adverts" />;
  const unread = enquiries.data.enquiries.filter((row) => row.status === "new").length;
  const choose = (next: Tab) => setParams(next === "campaigns" ? {} : { tab: next }, { replace: true });
  return (
    <div className={styles.page}>
      <BrandHero />
      <BrandStats showRevenue={superAdmin} stats={brandStats(campaigns.data.campaigns, deleted.data?.campaigns ?? null, enquiries.data.enquiries, campaigns.data.loadedAt)} />
      <BrandTabs value={tab} onChange={choose} tabs={[
        { value: "campaigns", label: "Campaigns", icon: MegaphoneIcon, count: campaigns.data.campaigns.length },
        { value: "brands", label: "Brands", icon: Building2Icon, count: brands.data.brands.length },
        { value: "enquiries", label: "Requests", icon: ClipboardListIcon, count: unread || enquiries.data.enquiries.length, waiting: unread > 0 },
        { value: "packages", label: "Packages", icon: LayersIcon, count: settings.data.settings.packages.length },
        { value: "settings", label: "Settings", icon: SettingsIcon },
      ]} />
      {tab === "campaigns" && <CampaignsTab now={campaigns.data.loadedAt} deleted={deleted} settings={settings.data.settings} campaigns={campaigns.data.campaigns} brands={brands.data.brands} onChanged={reload} />}
      {tab === "brands" && <BrandsTab brands={brands.data.brands} campaigns={campaigns.data.campaigns} onChanged={reload} />}
      {tab === "enquiries" && <RequestsTab settings={settings.data.settings} enquiries={enquiries.data.enquiries} brands={brands.data.brands} onChanged={() => { enquiries.reload(); reload(); }} />}
      {(tab === "packages" || tab === "settings") && <PackagesTab key={`${tab}-${settings.data.settings.updatedAt}`} part={tab} settings={settings.data.settings} onChanged={settings.reload} />}
    </div>
  );
}
