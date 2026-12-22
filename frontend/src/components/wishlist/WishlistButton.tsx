/**
 * The heart that saves a product to the wishlist or removes it. Module: wishlist (context/WishlistContext.tsx).
 * On cards (default) it is a round button in the photo's corner: put it beside the photo's link inside .card-photo.
 * `labelled` adds words, for the product page. aria-pressed says whether the product is saved.
 */
import { HeartIcon } from "lucide-react";
import { useWishlist, type WishlistProduct } from "../../context/WishlistContext";
import "./wishlist.css";

export default function WishlistButton({ product, labelled = false }: { product: WishlistProduct; labelled?: boolean }) {
  const { has, toggle } = useWishlist();
  const saved = has(product._id);
  return (
    <button type="button" className={labelled ? "wish-button is-labelled" : "wish-button"} aria-pressed={saved}
      aria-label={`Save ${product.name} to your wishlist`} onClick={() => toggle(product)}>
      <HeartIcon aria-hidden="true" />{labelled && <span>{saved ? "Saved to wishlist" : "Save to wishlist"}</span>}
    </button>
  );
}
