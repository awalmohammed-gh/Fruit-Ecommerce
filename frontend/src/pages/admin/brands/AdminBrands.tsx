/**
 * Admin "Brand Adverts" page (/admin/marketplace/brands, 2026-12-22): outside brands that pay for a picture advert.
 * Module: pages/admin (Marketing). Opens with marketplace:manage. Four tabs, kept in the address (?tab=):
 * - Campaigns (CampaignsTab.tsx): each advert with its pictures, days, price and state;
 * - Brands (BrandsTab.tsx): who they are and how to reach them (private);
 * - Requests (RequestsTab.tsx): what businesses sent from the store's "Advertise your brand" page.
 * - Packages (PackagesTab.tsx): places, days and price of each package, saved by the Super Admin only.
 * Only the Super Admin approves. Paystack confirms money paid online; Finance confirms the rest on its own page
 * (pages/admin/finance/FinanceBrandPayments.tsx).
 * Opening a campaign that has run shows how often it was seen and clicked (AdvertResults.tsx).
 * State: the lists stay here, so counts on the tabs and the campaign form's list of brands always agree.
 */
import { useSearchParams } from "react-router-dom";
import PageHeader from "../../../components/admin/PageHeader";
import { Tabs } from "../../../components/admin/Filters";
import { ErrorState, LoadingState, Notice } from "../../../components/admin/States";
import { brandsApi } from "../../../frontApisRoute/brands";
import { useResource } from "../../../hooks/useResource";
import CampaignsTab from "./CampaignsTab";
import BrandsTab from "./BrandsTab";
import PackagesTab from "./PackagesTab";
import RequestsTab from "./RequestsTab";
import pages from "../pages.module.css";

type Tab = "campaigns" | "brands" | "enquiries" | "packages";

export default function AdminBrands() {
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab");
  const tab: Tab = asked === "brands" || asked === "enquiries" || asked === "packages" ? asked : "campaigns";
  const campaigns = useResource("admin-brand-campaigns", brandsApi.campaigns);
  const brands = useResource("admin-brands", brandsApi.brands);
  const enquiries = useResource("admin-brand-enquiries", brandsApi.enquiries);
  const reload = () => { campaigns.reload(); brands.reload(); };
  const settings = useResource("admin-brand-settings", brandsApi.settings);
  const lists = [campaigns, brands, enquiries, settings], failed = lists.find((list) => list.error && !list.data);
  if (failed) return <ErrorState message={failed.error!} onRetry={() => lists.forEach((list) => list.reload())} />;
  if (!campaigns.data || !brands.data || !enquiries.data || !settings.data) return <LoadingState label="Loading brand adverts" />;
  const unread = enquiries.data.enquiries.filter((row) => row.status === "new").length;
  return (
    <div className={pages.stack16}>
      <PageHeader title="Brand Adverts" description="Other businesses pay to show a picture on GreenFarm. You approve the request, the brand pays with its private link, and the advert shows by itself." />
      <Notice tone="info">Starting, pausing or ending an advert reaches shoppers within about two minutes. A page that is already open keeps its advert until the shopper moves on.</Notice>
      <Tabs label="Brand adverts" value={tab} onChange={(next) => setParams(next === "campaigns" ? {} : { tab: next }, { replace: true })} tabs={[
        { value: "campaigns", label: "Campaigns", count: campaigns.data.campaigns.length }, { value: "brands", label: "Brands", count: brands.data.brands.length },
        { value: "enquiries", label: unread ? "New requests" : "Requests", count: unread || enquiries.data.enquiries.length },
        { value: "packages", label: "Packages" },
      ]} />
      {tab === "campaigns" && <CampaignsTab settings={settings.data.settings} campaigns={campaigns.data.campaigns} brands={brands.data.brands} onChanged={reload} />}
      {tab === "brands" && <BrandsTab brands={brands.data.brands} campaigns={campaigns.data.campaigns} onChanged={reload} />}
      {tab === "enquiries" && <RequestsTab settings={settings.data.settings} enquiries={enquiries.data.enquiries} brands={brands.data.brands} onChanged={() => { enquiries.reload(); reload(); }} />}
      {tab === "packages" && <PackagesTab key={settings.data.settings.updatedAt} settings={settings.data.settings} onChanged={settings.reload} />}
    </div>
  );
}
