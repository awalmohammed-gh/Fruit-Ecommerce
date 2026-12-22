/**
 * The storefront home page (redesigned 2026-12-22). Feature: storefront landing page.
 * Order: the hero (unchanged) → Shop by Category → running promotion campaigns → Sponsored Products (paid boosts
 * only) → Affordable Finds → Popular Products → Deals → Fresh Vegetables & Herbs → Rice, Grains & Foodstuffs → Fresh
 * Fruits → Meat, Fish & Seafood → Shop by Vendor → Recently Viewed → More Products to Explore, with the admin's promo
 * banners and the delivery-partner advert between them.
 * Settings (Admin → Settings → Homepage sections, SiteContent.home): which sections are hidden, how many cards a row
 * shows, the Affordable price range and when a card says "Only N left".
 * Every row loads its own data only when it comes near the screen, and is left out while it has nothing to show, so
 * the first view stays fast and the page never shows empty boxes. Prices and stock are checked again in the basket.
 * Removed in the redesign: featured products (replaced by paid Sponsored Products), the duplicate "Featured Aisles",
 * the hard-coded mango block, the static vendor picture, and the separate Flash Sales / Deals of the Week / New
 * Arrivals shelves (Deals and More Products to Explore cover them).
 */
import Hero from "../components/landing/Hero";
import HomeCategories from "../components/landing/HomeCategories";
import PromoBanners from "../components/landing/PromoBanner";
import PartnerCallout from "../components/landing/PartnerCallout";
import ProductShelf from "../components/landing/ProductShelf";
import VendorDiscovery from "../components/landing/VendorDiscovery";
import CampaignBanners from "../components/landing/CampaignBanners";
import RecentlyViewed from "../components/landing/RecentlyViewed";
import ExploreProducts from "../components/landing/ExploreProducts";
import { useSiteContent } from "../hooks/useSiteContent";
import { boostsApi } from "../frontApisRoute/boosts";
import { homeApi } from "../frontApisRoute/home";
import { productsApi } from "../frontApisRoute/products";
import { homeSettings, type HomeSection } from "../utils/homeSections";
import "./home.css";

/** The category rows: their section key, title, the categories they show and the pages "See all" opens. */
const CATEGORY_ROWS: { key: HomeSection; id: string; title: string; detail: string; categories: string; links: { to: string; label: string }[] }[] = [
  { key: "vegetables", id: "vegetables", title: "Fresh Vegetables & Herbs", detail: "Picked fresh for your kitchen.", categories: "vegetables-herbs",
    links: [{ to: "/category/vegetables-herbs", label: "See all" }] },
  { key: "grains", id: "grains", title: "Rice, Grains & Foodstuffs", detail: "Rice, beans, maize and more for every pot.", categories: "grains-cereals-legumes",
    links: [{ to: "/category/grains-cereals-legumes", label: "See all" }] },
  { key: "fruits", id: "fruits", title: "Fresh Fruits", detail: "Sweet, ripe and in season.", categories: "fresh-fruits",
    links: [{ to: "/category/fresh-fruits", label: "See all" }] },
  { key: "meatFish", id: "meat-fish", title: "Meat, Fish & Seafood", detail: "Fresh cuts and catch from local sellers.", categories: "meat-poultry,fish-seafood",
    links: [{ to: "/category/meat-poultry", label: "Meat" }, { to: "/category/fish-seafood", label: "Fish & seafood" }] },
];

const cedis = (amount: number) => `GH₵${amount.toLocaleString("en-GH")}`;

export default function Home() {
  const content = useSiteContent().data;
  const settings = homeSettings(content?.home);
  const show = (key: HomeSection) => !settings.hidden.includes(key);
  const size = settings.perSection;
  const popular = content?.sections.popular;
  const { affordableMin: min, affordableMax: max } = settings;
  const row = (key: HomeSection) => CATEGORY_ROWS.find((entry) => entry.key === key)!;
  const categoryRow = (key: HomeSection) => {
    const { id, title, detail, categories, links } = row(key);
    return show(key) && <ProductShelf key={key} id={id} title={title} detail={detail} limit={size} links={links}
      load={() => productsApi.list({ category: categories, stock: "in", sort: "rating", limit: size, view: "card" })} />;
  };

  return (
    <div className="greenfarm-home">
      <div className="home-container home-hero-wrap">
        <Hero />
      </div>
      <div className="home-container home-sections">
        <HomeCategories />
        <CampaignBanners id="home-campaigns" title="Promotions" />
        {show("sponsored") && <ProductShelf id="sponsored" title="Sponsored Products" detail="Products sellers pay to show here." tone="sponsored" sponsored
          limit={size} cacheKey={`sponsored:${size}`} load={() => boostsApi.sponsored(size)} />}
        {show("affordable") && <ProductShelf id="affordable" title="Affordable Finds" detail={`Everyday items from ${cedis(min)} to ${cedis(max)}.`}
          limit={size} cacheKey={`affordable:${size}:${min}:${max}`} load={() => homeApi.affordable(size)}
          links={[{ to: `/products?minPrice=${min}&maxPrice=${max}&stock=in&sort=price_asc`, label: "See all" }]} />}
        {show("popular") && <ProductShelf id="popular" title={popular?.heading || "Popular Products"} detail={popular?.description || "What customers buy most."}
          limit={size} cacheKey={`popular:${size}`} load={() => homeApi.popular(size)} links={[{ to: "/products?sort=rating", label: "See all" }]} />}
        <PromoBanners placement="home-top" />
        {show("deals") && <ProductShelf id="deals" title="Deals" detail="Sellers' own discounts, biggest first." tone="deals" variant="home-deal"
          limit={size} cacheKey={`deals:${size}`} load={() => productsApi.list({ onSale: true, stock: "in", sort: "discount", limit: size, view: "card" })}
          links={[{ to: "/deals", label: "See all deals" }]} />}
        {categoryRow("vegetables")}
        {categoryRow("grains")}
        {categoryRow("fruits")}
        <PromoBanners placement="home-middle" />
        {categoryRow("meatFish")}
        {show("vendors") && <VendorDiscovery />}
        <PartnerCallout />
        {show("recent") && <RecentlyViewed limit={size} />}
        <PromoBanners placement="home-bottom" />
        {show("explore") && <ExploreProducts pageSize={size} />}
      </div>
    </div>
  );
}
