/**
 * "Explore our services" and the main categories, in one box on the home page (2026-12-22). Feature: storefront
 * landing page. Not reusable outside the home page.
 * Top: three services, each a link: become a seller (/sell), become a delivery partner (/delivery-partner/apply),
 * advertise with us (/sell#advertise, which explains Product Boosts and Official Store adverts).
 * Below: GreenFarm's main categories as photo tiles (the same list and photos as Shop by Category at the top, larger),
 * each opening its category page.
 * Props: none. Hooks: useStoreCategories (the shared category list; no extra request when Shop by Category loaded it).
 * The tiles show at once from the built-in list, so the box never jumps while the store's list loads.
 */
import { Link } from "react-router-dom";
import { ArrowRight, Bike, Megaphone, ShoppingBasket, Store, type LucideIcon } from "lucide-react";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { mainCategorySlugs, storefrontCategories } from "../../utils/categoryPhotos";
import { responsiveImage } from "../../utils/links";

const SERVICES: { icon: LucideIcon; title: string; text: string; to: string; action: string }[] = [
  { icon: Store, title: "Become a seller", text: "Open your shop on GreenFarm and reach shoppers across Ghana.", to: "/sell", action: "Start selling" },
  { icon: Bike, title: "Become a delivery partner", text: "Deliver GreenFarm orders to homes near you.", to: "/delivery-partner/apply", action: "Apply to deliver" },
  { icon: Megaphone, title: "Advertise with us", text: "Grow your brand: show your products or your whole store on the home page.", to: "/sell#advertise", action: "See how" },
];

export default function ServicesAndCategories() {
  const { data } = useStoreCategories();
  const categories = storefrontCategories(data?.categories).filter((category) => mainCategorySlugs.includes(category.slug));

  return (
    <section id="services" className="home-services" aria-labelledby="services-heading">
      <h2 id="services-heading" className="home-services-title">Explore our services</h2>
      <ul className="home-services-list">
        {SERVICES.map(({ icon: Icon, title, text, to, action }) => (
          <li key={title}>
            <Link to={to} className="home-service">
              <span className="home-service-icon"><Icon aria-hidden="true" /></span>
              <span className="home-service-text">
                <strong>{title}</strong>
                <span>{text}</span>
                <span className="home-service-action">{action} <ArrowRight aria-hidden="true" /></span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <h3 className="home-services-subtitle">Our main categories</h3>
      <ul className="home-category-tiles">
        {categories.map((category) => (
          <li key={category.slug}>
            <Link to={`/category/${encodeURIComponent(category.slug)}`} className="home-category-tile">
              <span className="home-category-tile-photo">
                {category.photo
                  ? <img {...responsiveImage(category.photo, 320, "(max-width: 767px) 30vw, 10rem")} alt="" loading="lazy" decoding="async" width="160" height="120" />
                  : <ShoppingBasket aria-hidden="true" />}
              </span>
              <span className="home-category-tile-name">{category.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
