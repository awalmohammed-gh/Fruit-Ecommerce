/**
 * Compact product card for the home page shelves (through landing/ProductShelf.tsx) and related products on
 * the product page (product/ProductShelves.tsx). Feature: storefront. Reusable.
 * Props: product (a public listing with its seller and checkoutAvailable) and an optional homepage shelf variant.
 * Uses useCart() for the full-width "Add to cart" button, which becomes a quantity stepper once the product is in
 * the basket. A product with several selling options says "From" its lowest price and "Choose option", which opens
 * its page. With nothing in stock but a pre-order open, it says "Pre-order" and when the goods are expected, and the
 * button opens the page, where the terms are. Shows the seller with VendorLink. Listings whose seller
 * can't take online orders yet show a note instead of cart controls. No loading state of its own: the shelf
 * shows placeholders until data arrives.
 */
import { Link } from "react-router-dom";
import VendorLink from "../common/VendorLink";
import type { Product } from "../../types";
import { Leaf, Minus, Plus, ShoppingCart, Star } from "lucide-react";
import { useCart } from "../../context/CartContext";
import { productPath, sizedImage } from "../../utils/links";
import { maxQuantity } from "../../utils/orderLimits";
import { hasChoices, pricePrefix } from "../../utils/sellingOptions";
import { cardState } from "../../utils/preorders";

const formatPrice = (price: number) =>
  price.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

const ProductCard = ({ product, variant }: { product: Product; variant?: "home" | "home-deal" | "home-new" }) => {
  const { items, addToCart, updateQuantity } = useCart();
  const { available, muted, badge, link, blocked, expected } = cardState(product);
  const cartItem = items.find((item) => item.product._id === product._id);

  return (
    <article data-variant={variant} className="product-card group relative flex flex-col min-w-0 rounded-2xl border border-app-border bg-white p-2 sm:p-2.5 transition-all duration-300 hover:border-app-green/20 hover:shadow-lg hover:shadow-app-green/5 motion-safe:hover:-translate-y-0.5">
      <Link
        to={productPath(product)}
        aria-label={`View ${product.name}`}
        className="relative block aspect-square rounded-xl bg-[#f4f5f0] overflow-hidden"
      >
        <img
          src={sizedImage(product.image, 480)}
          alt={`${product.name} product image`}
          loading="lazy"
          decoding="async"
          width={320}
          height={320}
          className={`w-full h-full object-contain p-4 sm:p-6 transition-transform duration-500 motion-safe:group-hover:scale-105 ${muted ? "opacity-50 grayscale" : ""}`}
        />
        {(!variant || variant === "home-deal") && <div className="absolute top-2 left-2 right-2 flex items-start justify-between gap-1">
          {product.discount > 0 ? (
            <span className="rounded-full bg-orange-100 px-2 py-0.5 text-ui-caption font-semibold text-orange-800">
              -{product.discount}%
            </span>
          ) : <span />}
          {!variant && product.isOrganic && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-ui-caption font-semibold text-app-green">
              <Leaf className="size-3" aria-hidden="true" />
              <span className="hidden sm:inline">Organic</span>
            </span>
          )}
        </div>}
        {variant === "home-new" && <span className="home-product-new">New</span>}
        {badge && (
          <span className={`absolute bottom-2 left-2 rounded-full px-2.5 py-1 text-ui-caption font-semibold ${muted ? "bg-white text-gray-600" : "bg-app-green text-white"}`}>
            {badge}
          </span>
        )}
      </Link>

      <div className="flex flex-col flex-1 px-1.5 pt-3 pb-1">
        <div className="flex items-center justify-between gap-2 text-ui-caption text-app-text-light">
          <span>{hasChoices(product) ? `${product.optionCount} options` : `Per ${product.unit}`}</span>
          {product.reviewCount > 0 && (
            <span className="inline-flex items-center gap-1">
              <Star className="size-3.5 text-amber-600 fill-amber-500" aria-hidden="true" />
              <span className="font-medium text-gray-700">{product.rating}</span>
              <span className="hidden sm:inline">({product.reviewCount})</span>
            </span>
          )}
        </div>
        <Link
          to={productPath(product)}
          className="mt-1.5 text-app-green hover:text-app-orange-dark"
        >
          <h3 className="line-clamp-2 min-h-10">{product.name}</h3>
        </Link>
        {product.seller && <VendorLink seller={product.seller} />}

        <div className="product-card-buy mt-auto pt-3 flex flex-col gap-2.5">
          <div className="product-card-prices min-w-0">
            <p className="product-card-price text-ui-card font-semibold text-app-green leading-none wrap-anywhere">
              {pricePrefix(product)}{formatPrice(product.price)}
            </p>
            {product.originalPrice > product.price && (
              <p className="product-card-original text-ui-caption text-app-text-light line-through mt-1">
                {formatPrice(product.originalPrice)}
              </p>
            )}
            {expected && <p className="text-ui-caption text-app-text-light mt-1">{expected}</p>}
          </div>

          {product.checkoutAvailable === false ? (
            <span className="text-ui-caption text-app-text-light">Online checkout unavailable</span>
          ) : link ? (
            <Link
              to={productPath(product)}
              aria-label={link === "Pre-order" ? `Pre-order ${product.name}` : `Choose an option for ${product.name}`}
              className="product-card-add inline-flex h-10 w-full items-center justify-center rounded-full bg-app-green px-3 text-ui-button font-semibold text-white hover:bg-app-green-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-green/30 transition-colors"
            >
              <span className="truncate">{link}</span>
            </Link>
          ) : cartItem ? (
            <div
              role="group"
              aria-label={`${product.name} quantity in cart`}
              className="product-card-stepper flex h-10 w-full items-center justify-between rounded-full bg-app-green px-1 text-white"
            >
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => updateQuantity(cartItem, cartItem.quantity - 1)}
                className="size-8 sm:size-9 flex-center rounded-full hover:bg-app-green-light"
              >
                <Minus className="size-3.5" />
              </button>
              <output aria-live="polite" className="min-w-5 text-center text-ui-body font-semibold">
                {cartItem.quantity}
              </output>
              <button
                type="button"
                aria-label="Increase quantity"
                disabled={cartItem.quantity >= maxQuantity(product, cartItem)}
                onClick={() => updateQuantity(cartItem, cartItem.quantity + 1)}
                className="size-8 sm:size-9 flex-center rounded-full hover:bg-app-green-light disabled:opacity-40"
              >
                <Plus className="size-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => addToCart(product)}
              disabled={!available}
              aria-label={available ? `Add ${product.name} to cart` : `${product.name}: ${blocked.toLowerCase()}`}
              className="product-card-add inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-app-green px-3 text-ui-button font-semibold text-white hover:bg-app-green-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-green/30 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed transition-colors"
            >
              <ShoppingCart className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{available ? "Add to cart" : blocked}</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
};
export default ProductCard;
