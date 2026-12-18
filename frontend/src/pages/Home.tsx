/**
 * The storefront home page. Feature: storefront landing page.
 * Puts together the hero, categories, popular products, deals, the seasonal promotion
 * and adverts, plus the marketplace vendor cards and a New Arrivals shelf.
 * Phase 10 step 4: a "Featured products" shelf (the admin's picks, from GET /api/content/featured/products) under
 * the categories; it is hidden when nothing is featured. Featured sellers lead the vendor cards (VendorDiscovery).
 * Phase 10 step 5: the running promotion campaigns (CampaignBanners) sit just under the categories, and the row is
 * left out while no campaign is running.
 * Sections lower on the page load their data only when they come near the viewport, so the first view
 * stays fast. Each section handles its own loading, error and empty states.
 */
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import Hero from "../components/landing/Hero";
import HomeCategories from "../components/landing/HomeCategories";
import PopularProduct from "../components/landing/PopularProduct";
import PromoBanners from "../components/landing/PromoBanner";
import DealsShelf from "../components/landing/DealsShelf";
import CategoryAisles from "../components/landing/CategoryAisles";
import PartnerCallout from "../components/landing/PartnerCallout";
import ProductShelf from "../components/landing/ProductShelf";
import VendorDiscovery from "../components/landing/VendorDiscovery";
import CampaignBanners from "../components/landing/CampaignBanners";
import { useNearViewport } from "../hooks/useNearViewport";
import { featuredApi } from "../frontApisRoute/featured";
import { responsiveImage } from "../utils/links";
import "./home.css";

export default function Home() {
  const { ref: seasonalRef, near: seasonalVisible } = useNearViewport(true, { margin: "0px" });

  return (
    <div className="greenfarm-home">
      <div className="home-container home-hero-wrap">
        <Hero />
      </div>
      <div className="home-container home-sections">
        <HomeCategories />
        <CampaignBanners id="home-campaigns" title="Promotions" />
        <ProductShelf id="featured-products" title="Featured products" kind="featured" load={featuredApi.products} limit={8}
          seeAll={{ to: "/products", label: "Shop all products" }} />
        <VendorDiscovery />
        <ProductShelf id="flash-sales" title="Flash Sales" kind="deals"
          query={{ onSale: true, stock: "in", sort: "discount", limit: 6 }} seeAll={{ to: "/deals", label: "See all flash sales" }} />
        <section className="home-promo" aria-labelledby="vendor-promo-heading">
          <img {...responsiveImage("/content/market-hero.jpg", 960, "(max-width: 767px) 65vw, 50vw")} alt="" loading="lazy" decoding="async" />
          <div>
            <h2 id="vendor-promo-heading">Shop from trusted vendors</h2>
            <p>Support local businesses.</p>
            <Link to="/vendors">Explore vendors <ArrowRight aria-hidden="true" /></Link>
          </div>
        </section>
        <ProductShelf id="new-arrivals" title="New Arrivals" kind="newest"
          query={{ sort: "newest", stock: "in", limit: 6 }} seeAll={{ to: "/products?sort=newest&stock=in", label: "See all new arrivals" }} />
        <PartnerCallout />
        <DealsShelf />
        <CategoryAisles />
        <section className="home-promo home-promo-groceries" aria-labelledby="grocery-promo-heading">
          <img {...responsiveImage("/content/greenfarm-hero.jpg", 960, "(max-width: 767px) 65vw, 50vw")} alt="" loading="lazy" decoding="async" />
          <div>
            <h2 id="grocery-promo-heading">Everyday groceries, hassle-free</h2>
            <Link to="/products">Start shopping <ArrowRight aria-hidden="true" /></Link>
          </div>
        </section>
        <PopularProduct />
        <section ref={seasonalRef} className="home-seasonal" aria-labelledby="seasonal-heading">
          <div className="home-seasonal-copy">
            <h2 id="seasonal-heading">In season now</h2>
            <p>Fresh mangoes for your fruit bowl.</p>
            <Link to="/search?q=mango" className="home-section-link">
              Shop seasonal picks <ArrowRight aria-hidden="true" />
            </Link>
          </div>
          <img
            {...responsiveImage("/content/mangoes.jpg", 480, "(max-width: 600px) 35vw, 12rem")}
            className="home-seasonal-photo"
            data-revealed={seasonalVisible || undefined}
            alt=""
            loading="lazy"
            decoding="async"
            width={480}
            height={480}
          />
        </section>
        <PromoBanners placement="home-top" />
        <PromoBanners placement="home-middle" />
        <PromoBanners placement="home-bottom" />
      </div>
    </div>
  );
}
