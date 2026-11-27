import { ShoppingBasket } from "lucide-react";
import ProductShelf from "./ProductShelf";
import { useStoreCategories } from "../../hooks/useStoreCategories";
import { sizedImage } from "../../utils/links";
import { categoryPhoto, inHomeOrder } from "../../utils/categoryPhotos";

interface CategoryAislesProps {
  /** Which aisles to show, by position, so other sections can sit between them: [from, to). */
  from?: number;
  to?: number;
}

/**
 * One shelf per category that has products, in the same order as the round category tiles, numbered like
 * aisles in a market. Each loads only as it nears the screen.
 */
export default function CategoryAisles({ from = 0, to }: CategoryAislesProps) {
  const { categories, data } = useStoreCategories();
  const shown = inHomeOrder(categories.filter((category) => category.productCount > 0)).slice(from, to);
  if (!shown.length) return null;
  return (
    <div className="home-aisles">
      {shown.map((category, index) => {
        // Same photo as the round category tile: the category's own image, else the home page's photo, else
        // a product's photo.
        const own = data?.categories.find((item) => item.slug === category.slug)?.image;
        const photo = categoryPhoto({ slug: category.slug, image: own }) || category.image;
        return (
          <ProductShelf
            key={category.slug}
            id={`aisle-${category.slug}`}
            lazy
            query={{ category: category.slug, stock: "in", sort: "rating", limit: 12 }}
            heading={<>
              <span className="aisle-photo" aria-hidden="true">
                {photo ? <img src={sizedImage(photo, 120)} alt="" loading="lazy" decoding="async" width="56" height="56" /> : <ShoppingBasket />}
              </span>
              <div>
                <p className="home-eyebrow">Aisle {String(from + index + 1).padStart(2, "0")}</p>
                <h2>{category.name}</h2>
              </div>
            </>}
            seeAll={{ to: `/category/${encodeURIComponent(category.slug)}`, label: `See all ${category.productCount}` }}
            end={{ title: `Shop all ${category.name}`, detail: `${category.productCount} ${category.productCount === 1 ? "product" : "products"}`, image: photo || undefined }}
          />
        );
      })}
    </div>
  );
}
