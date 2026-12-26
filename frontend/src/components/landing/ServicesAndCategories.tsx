/**
 * "Explore our services" and the main categories, in one box on the home page (2026-12-22, restyled the same day).
 * Feature: storefront landing page. Not reusable outside the home page.
 * Top, on dark green: three services, each a link: become a seller (/sell), become a delivery partner
 * (/delivery-partner/apply), advertise with us (/promote-your-brand, which shows how a brand looks here; sellers find
 * their own adverts from there).
 * Below: GreenFarm's main categories as photo cards with the name on the photo, each opening its category page, then
 * "All products". The number of products shows on wider screens, for categories that have some.
 * Props: none. Hooks: useStoreCategories (the shared category list).
 * The cards show at once from the built-in list, so the box never jumps while the store's list loads.
 */
import { Link } from "react-router-dom";
import { ArrowRight, Bike, Fish, Megaphone, ShoppingBasket, Store, type LucideIcon } from "lucide-react";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { mainCategorySlugs, storefrontCategories } from "../../utils/categoryPhotos";
import { categoriesPath, productCount } from "../../utils/categoryMenu";
import { responsiveImage } from "../../utils/links";

const SERVICES: { icon: LucideIcon; title: string; text: string; to: string; action: string }[] = [
  { icon: Store, title: "Become a seller", text: "Open your shop on GreenFarm and reach shoppers across Ghana.", to: "/sell", action: "Start selling" },
  { icon: Bike, title: "Become a delivery partner", text: "Deliver GreenFarm orders to homes near you.", to: "/delivery-partner/apply", action: "Apply to deliver" },
  { icon: Megaphone, title: "Advertise with us", text: "Show your brand to people while they shop for food. Choose a plan to start.", to: "/promote?for=brand", action: "See plans" },
];

export default function ServicesAndCategories() {
  const { data } = useStoreCategories();
  const categories = storefrontCategories(data?.categories).filter((category) => mainCategorySlugs.includes(category.slug));

  return (
    <section id="services" className="home-services" aria-labelledby="services-heading">
      <div className="home-services-top">
        <h2 id="services-heading">Explore our services</h2>
        <p className="home-services-lead">Sell, deliver or advertise: grow with GreenFarm.</p>
        <ul className="home-services-list">
          {SERVICES.map(({ icon: Icon, title, text, to, action }) => (
            <li key={title}>
              <Link to={to} className="home-service">
                <span className="home-service-icon"><Icon aria-hidden="true" /></span>
                <span className="home-service-text">
                  <strong>{title}</strong>
                  <span>{text}</span>
                </span>
                <span className="home-service-action"><span>{action}</span> <ArrowRight aria-hidden="true" /></span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div className="home-services-categories">
        <div className="home-section-heading">
          <h3 className="home-services-subtitle">Our main categories</h3>
          <Link to={categoriesPath()} className="home-section-link" aria-label="View all categories">View all <ArrowRight aria-hidden="true" /></Link>
        </div>
        <ul className="home-category-tiles">
          {categories.map((category) => {
            // Until the category gets a photo (Admin → Categories, or its first product).
            const NoPhoto = category.slug === "fish-seafood" ? Fish : ShoppingBasket;
            return <li key={category.slug}>
              <Link to={`/category/${encodeURIComponent(category.slug)}`} className="home-category-tile">
                {category.photo
                  ? <img {...responsiveImage(category.photo, 480, "(max-width: 767px) 30vw, (max-width: 1023px) 23vw, 12rem")} alt="" loading="lazy" decoding="async" width="240" height="240" />
                  : <NoPhoto className="home-category-tile-icon" aria-hidden="true" />}
                <span className="home-category-tile-name">
                  <strong>{category.name}</strong>
                  {category.productCount > 0 && <span>{productCount(category.productCount)}</span>}
                </span>
              </Link>
            </li>;
          })}
          <li>
            <Link to="/products" className="home-category-tile is-all">
              <ShoppingBasket className="home-category-tile-icon" aria-hidden="true" />
              <span className="home-category-tile-name"><strong>All products</strong><span>See everything</span></span>
            </Link>
          </li>
        </ul>
      </div>
    </section>
  );
}
