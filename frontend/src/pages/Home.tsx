/**
 * The storefront home page. Feature: storefront landing page.
 * Puts together the hero, categories, popular products, deals, the seasonal promotion, delivery information
 * and adverts, plus two marketplace sections: VendorDiscovery (newest sellers, with links to the seller
 * directory and the seller application) and a New arrivals shelf.
 * Sections lower on the page load their data only when they come near the viewport, so the first view
 * stays fast. Each section handles its own loading, error and empty states.
 */
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import Hero from "../components/landing/Hero";
import HomeCategories from "../components/landing/HomeCategories";
import PopularProduct from "../components/landing/PopularProduct";
import PromoBanners from "../components/landing/PromoBanner";
import DeliveryMeter from "../components/landing/DeliveryMeter";
import DealsShelf from "../components/landing/DealsShelf";
import CategoryAisles from "../components/landing/CategoryAisles";
import PartnerCallout from "../components/landing/PartnerCallout";
import ProductShelf from "../components/landing/ProductShelf";
import VendorDiscovery from "../components/landing/VendorDiscovery";
import { useNearViewport } from "../hooks/useNearViewport";
import { responsiveImage } from "../utils/links";
import "./home.css";

export default function Home() {
  const { ref: seasonalRef, near: seasonalVisible } = useNearViewport(true, { margin: "0px" });

  return (
    <div className="greenfarm-home">
      <div className="home-hero-wrap"><Hero /></div>
      <div className="home-container home-sections">
        <DeliveryMeter />
        <HomeCategories />
        <PopularProduct />
        <DealsShelf />
        <VendorDiscovery />
        <ProductShelf id="new-arrivals" title="New arrivals" kind="newest"
          query={{ sort: "newest", limit: 4 }} seeAll={{ to: "/products?sort=newest", label: "See new arrivals" }} />
        <CategoryAisles />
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
        <PartnerCallout />
      </div>
    </div>
  );
}
