/**
 * CartSuggestions: the two product rows under the basket, Recently Viewed and Top Selling Items. Module: components/cart;
 * used by pages/Cart.tsx, also when the basket is empty.
 *
 * They are the home page's own rows, so they look and work the same: Recently Viewed is the shopper's own list
 * (landing/RecentlyViewed.tsx) and Top Selling is what customers received most in the last 30 days, filled up with the best
 * rated (GET /api/home/popular). A row loads when it comes near the screen, and one with nothing to show is left out.
 * Props: none. The number of cards is the administrator's (Homepage settings).
 */
import ProductShelf from "../landing/ProductShelf";
import RecentlyViewed from "../landing/RecentlyViewed";
import { homeApi } from "../../frontApisRoute/home";
import { useSiteContent } from "../../hooks/useSiteContent";
import { homeSettings } from "../../utils/homeSections";
import "../../pages/home.css";

export default function CartSuggestions() {
  const { perSection: size } = homeSettings(useSiteContent().data?.home);
  return (
    <div className="greenfarm-home basket-suggestions">
      <div className="home-container home-sections">
        <RecentlyViewed limit={size} />
        <ProductShelf id="top-selling" title="Top Selling Items" detail="What customers buy most." limit={size} cacheKey={`popular:${size}`}
          load={() => homeApi.popular(size)} links={[{ to: "/products?sort=rating", label: "See all" }]} />
      </div>
    </div>
  );
}
