/**
 * CategoryAisles: the home page's "shop by aisle" grid of main categories with their photos. Module:
 * components/landing (feature: marketplace). Only categories with products show; retired ones never do.
 * Hooks: useStoreCategories (GET /api/categories, shared by the whole storefront).
 */
import { ArrowRight, ShoppingBasket } from "lucide-react";
import { Link } from "react-router-dom";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { storefrontCategories } from "../../utils/categoryPhotos";
import { categoryPath, responsiveImage } from "../../utils/links";
import ContentLink from "../common/ContentLink";

// The aisles shown first when they have stock; the rest follow in storefront order.
const featuredCategories = ["vegetables-herbs", "fresh-fruits", "dairy-eggs", "grains-cereals-legumes", "bakery-snacks", "beverages"];
const formatCount = new Intl.NumberFormat("en-GH");

export default function CategoryAisles() {
  const { data } = useStoreCategories();
  // Main categories (then any an admin added) that have products; retired categories never show.
  const stocked = storefrontCategories(data?.categories).filter((category) => category.productCount > 0);
  const aisles = [
    ...stocked.filter(({ slug }) => featuredCategories.includes(slug)),
    ...stocked.filter(({ slug }) => !featuredCategories.includes(slug)),
  ].slice(0, 6);
  if (!aisles.length) return null;

  return (
    <section className="home-aisles" aria-labelledby="featured-aisles-heading">
      <div className="home-section-heading">
        <h2 id="featured-aisles-heading">Featured Aisles</h2>
        <ContentLink to="#categories" className="home-section-link">All categories <ArrowRight aria-hidden="true" /></ContentLink>
      </div>
      <ul className="home-aisles-grid">
        {aisles.map((category, index) => {
          const { photo } = category;
          const wide = index === 0 || (aisles.length > 2 && aisles.length % 2 === 0 && index === aisles.length - 1);
          return (
            <li key={category.slug}>
              <Link to={categoryPath(encodeURIComponent(category.slug))} className="home-aisle">
                {photo
                  ? <img {...responsiveImage(photo, wide ? 800 : 480, wide ? "(max-width: 767px) 94vw, 45vw" : "(max-width: 767px) 46vw, 30vw")} alt="" loading="lazy" decoding="async" width={480} height={480} />
                  : <span className="home-aisle-icon"><ShoppingBasket aria-hidden="true" /></span>}
                <span className="home-aisle-label">
                  <span className="home-aisle-name">{category.name}</span>
                  <span className="home-aisle-count">{formatCount.format(category.productCount)} {category.productCount === 1 ? "product" : "products"}</span>
                </span>
                <span className="home-aisle-arrow"><ArrowRight aria-hidden="true" /></span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
