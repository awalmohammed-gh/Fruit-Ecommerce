import { ArrowRight, ShoppingBasket } from "lucide-react";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { categoryPhoto, inHomeOrder } from "../../utils/categoryPhotos";
import { categoryPath, responsiveImage } from "../../utils/links";
import ContentLink from "../common/ContentLink";
import ProductShelf from "./ProductShelf";

export default function CategoryAisles() {
  const { categories } = useStoreCategories();
  const aisles = inHomeOrder(categories.filter((category) => category.productCount > 0)).slice(0, 2);
  if (!aisles.length) return null;

  return (
    <section className="home-aisles" aria-labelledby="featured-aisles-heading">
      <div className="home-section-heading">
        <h2 id="featured-aisles-heading">Featured aisles</h2>
        <ContentLink to="#categories" className="home-section-link">All categories <ArrowRight aria-hidden="true" /></ContentLink>
      </div>
      <div className="home-aisles-grid">
        {aisles.map((category) => {
          const photo = categoryPhoto(category);
          return (
            <ProductShelf
              key={category.slug}
              id={`aisle-${category.slug}`}
              title={category.name}
              kind="aisle"
              query={{ category: category.slug, sort: "rating", stock: "in", limit: 4 }}
              seeAll={{ to: categoryPath(encodeURIComponent(category.slug)), label: "Shop all" }}
              aislePhoto={photo
                ? <img {...responsiveImage(photo, 640, "(max-width: 767px) 92vw, 600px")} alt="" loading="lazy" decoding="async" width={640} height={320} />
                : <ShoppingBasket className="home-aisle-icon" aria-hidden="true" />}
            />
          );
        })}
      </div>
    </section>
  );
}
