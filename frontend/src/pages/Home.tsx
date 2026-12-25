/**
 * The storefront home page (redesigned 2026-12-22, order changed the same day at the owner's request).
 * Feature: storefront landing page.
 * Order: the hero (with one paid brand advert as its second slide, when one runs) → What we offer (colour tiles that
 * slide) → Flash Deals → Affordable Finds → a paid brand advert (components/brands/BrandAdvert) → running promotion campaigns and the
 * top promo banner → Recently Viewed → Sponsored Products (paid boosts only, its own colour) → Explore our services
 * with the main categories as photo tiles → the paid "<Store> Official Store" row → Popular Products (staff can
 * name it, e.g. "Popular picks") → the invitation to brands (components/landing/BrandInvite) → Fresh Vegetables & Herbs →
 * Rice, Grains & Foodstuffs → Fresh Fruits → (middle banner) → Meat, Fish & Seafood → Shop by
 * Vendor → the delivery-partner advert (kept for now; the owner decides after seeing the page) → (bottom banner) →
 * More Products to Explore.
 * Settings (Admin → Settings → Homepage sections, SiteContent.home): which sections are hidden, how many cards a row
 * shows, the Affordable price range and when a card says "Only N left".
 * Every row loads its own data only when it comes near the screen, and is left out while it has nothing to show, so
 * the first view stays fast and the page never shows empty boxes. Prices and stock are checked again in the basket.
 * Removed at the owner's request (2026-12-22): the Shop by Category circles; the header row and the phone's Categories tab
 * lead to the categories.
 * Removed in the redesign: featured products (replaced by paid Sponsored Products), the duplicate "Featured Aisles",
 * the hard-coded mango block, the static vendor picture, and the separate Flash Sales / Deals of the Week / New
 * Arrivals shelves (Flash Deals and More Products to Explore cover them).
 */
import Hero from "../components/landing/Hero";
import StoreOffers from "../components/landing/StoreOffers";
import PromoBanners from "../components/landing/PromoBanner";
import PartnerCallout from "../components/landing/PartnerCallout";
import ProductShelf from "../components/landing/ProductShelf";
import VendorDiscovery from "../components/landing/VendorDiscovery";
import BrandInvite from "../components/landing/BrandInvite";
import CampaignBanners from "../components/promotions/CampaignBanners";
import RecentlyViewed from "../components/landing/RecentlyViewed";
import ExploreProducts from "../components/landing/ExploreProducts";
import ServicesAndCategories from "../components/landing/ServicesAndCategories";
import OfficialStore from "../components/landing/OfficialStore";
import { BrandRow } from "../components/brands/BrandAdvert";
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
        <StoreOffers affordable={{ min, max }} />
        {show("deals") && <ProductShelf id="deals" title="Flash Deals" detail="Sellers' own discounts, biggest first." tone="deals" variant="home-deal"
          limit={size} cacheKey={`deals:${size}`} load={() => productsApi.list({ onSale: true, stock: "in", sort: "discount", limit: size, view: "card" })}
          links={[{ to: "/deals", label: "See all deals" }]} />}
        {show("affordable") && <ProductShelf id="affordable" title="Affordable Finds" detail={`Everyday items from ${cedis(min)} to ${cedis(max)}.`}
          limit={size} cacheKey={`affordable:${size}:${min}:${max}`} load={() => homeApi.affordable(size)}
          links={[{ to: `/products?minPrice=${min}&maxPrice=${max}&stock=in&sort=price_asc`, label: "See all" }]} />}
        <BrandRow />
        <CampaignBanners place="home" title="Promotions" />
        <PromoBanners placement="home-top" />
        {show("recent") && <RecentlyViewed limit={size} />}
        {show("sponsored") && <ProductShelf id="sponsored" title="Sponsored Products" detail="Products sellers pay to show here." tone="sponsored" sponsored
          limit={size} cacheKey={`sponsored:${size}`} load={() => boostsApi.sponsored(size)} />}
        {show("services") && <ServicesAndCategories />}
        {show("officialStore") && <OfficialStore limit={size} />}
        {show("popular") && <ProductShelf id="popular" title={popular?.heading || "Popular Products"} detail={popular?.description || "What customers buy most."}
          limit={size} cacheKey={`popular:${size}`} load={() => homeApi.popular(size)} links={[{ to: "/products?sort=rating", label: "See all" }]} />}
        {show("brandInvite") && <BrandInvite />}
        {categoryRow("vegetables")}
        {categoryRow("grains")}
        {categoryRow("fruits")}
        <PromoBanners placement="home-middle" />
        {categoryRow("meatFish")}
        {show("vendors") && <VendorDiscovery />}
        <PartnerCallout />
        <PromoBanners placement="home-bottom" />
        {show("explore") && <ExploreProducts pageSize={size} />}
      </div>
    </div>
  );
}
