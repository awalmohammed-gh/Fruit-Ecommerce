import { Link } from "react-router-dom";
import { ShoppingBasket } from "lucide-react";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { useSiteContent } from "../../hooks/useSiteContent";
import { responsiveImage } from "../../utils/links";
import { categoryPhoto, homeCategories as defaults, inHomeOrder } from "../../utils/categoryPhotos";

export default function HomeCategories() {
  const { categories, data, error, reload } = useStoreCategories();
  const heading = useSiteContent().data?.sections.categories;

  const shown = data
    ? inHomeOrder(categories).map((category) => {
        const savedImage = data.categories.find((item) => item.slug === category.slug)?.image;
        return {
          ...category,
          image: savedImage || categoryPhoto({ slug: category.slug }) || category.image,
        };
      })
    : defaults;

  return (
    <section id="categories" className="home-categories" aria-labelledby="categories-heading">
      <div className="category-heading">
        <p className="home-eyebrow">Explore our range</p>
        <h2 id="categories-heading">{heading?.heading || "Shop by category"}</h2>
        <p>
          {heading?.description && heading.description !== "From fresh picks to the essentials you reach for every day."
            ? heading.description
            : "Everything you need for a fresh and well-stocked kitchen."}
        </p>
      </div>
      <div className="category-grid">
        {shown.map((category) => (
          <Link key={category.slug} to={`/category/${encodeURIComponent(category.slug)}`} className="category-tile">
            {category.image ? (
              // Tiles are drawn at min(76%, 6rem): about 4.5rem on phones.
              <img {...responsiveImage(category.image, 300, "(max-width: 767px) 4.5rem, 6rem")} alt="" loading="lazy" decoding="async" width="180" height="180" />
            ) : (
              <ShoppingBasket aria-hidden="true" />
            )}
            <h3>{category.name}</h3>
          </Link>
        ))}
      </div>
      {error && (
        <p className="category-retry">
          The category list is temporarily unavailable. <button onClick={reload}>Try again</button>
        </p>
      )}
      {data && !categories.length && (
        <p className="home-catalog-status">
          Categories are being restocked. <Link to="/products">Browse all products</Link>
        </p>
      )}
    </section>
  );
}
