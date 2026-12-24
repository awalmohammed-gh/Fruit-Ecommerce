/**
 * The product card for the home page rows (through landing/ProductShelf.tsx) and related products on the product
 * page (product/ProductShelves.tsx). Feature: storefront. Reusable: every homepage section uses this one card.
 *
 * Shows, top to bottom: the photo (same square for every card, never stretched) with a Sponsored label when the
 * listing is a paid boost and the discount when there is a real one; the selling unit ("Per 25kg bag", or how many
 * options and the one the price is for); the name (two lines at most); "Sold by" the seller, linking to its store;
 * the price and the price before the discount; the stock of the option the price is for ("18 in stock",
 * "Only 3 left", "Out of stock", or the pre-order's state), as words with an icon, so it never relies on colour;
 * and the cart controls. The heart in the photo's corner saves it to the wishlist (wishlist/WishlistButton.tsx).
 *
 * Props: product (a public listing: its seller, checkoutAvailable and unitStock), variant (a homepage layout hint,
 * kept for the shelves' styles) and sponsored (the Sponsored label; only the sponsored row sets it, from paid boosts).
 * Stock: `unitStock` is the stock of the shown option (never several sizes added together), falling back to `stock`
 * for listings from before the field existed. The low-stock level is the admin's (Homepage sections), 5 by default.
 * The label is information only: the basket and checkout check stock again on the server.
 * Cart: useCart(). "Add to cart" becomes a quantity stepper once the product is in the basket; a product with several
 * options says "Choose option" and opens its page. An open pre-order's badge and button say "Order"; the button opens its
 * page, which says when the goods are expected. No loading state of its own: the row shows placeholders until data arrives.
 */
import { Link } from "react-router-dom";
import { CircleAlert, CircleCheck, CircleX, Clock, Leaf, Minus, Plus, ShoppingCart, Star } from "lucide-react";
import VendorLink from "../common/VendorLink";
import WishlistButton from "../wishlist/WishlistButton";
import type { Product } from "../../types";
import { useCart } from "../../context/CartContext";
import { useSiteContent } from "../../hooks/useSiteContent";
import { productPath, sizedImage } from "../../utils/links";
import { maxQuantity } from "../../utils/orderLimits";
import { hasChoices, pricePrefix } from "../../utils/sellingOptions";
import { cardState } from "../../utils/preorders";
import { homeSettings } from "../../utils/homeSections";
import { stockLabel, type StockState } from "../../utils/stockLabel";
import "./productCard.css";

const formatPrice = (price: number) =>
  price.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

const STOCK_ICONS: Record<StockState, typeof CircleCheck> = { in: CircleCheck, low: CircleAlert, out: CircleX, preorder: Clock, closed: CircleX };

interface ProductCardProps {
  product: Product;
  variant?: "home" | "home-deal" | "home-new";
  sponsored?: boolean;
}

const ProductCard = ({ product, variant, sponsored = false }: ProductCardProps) => {
  const { items, addToCart, updateQuantity } = useCart();
  const { lowStockAt } = homeSettings(useSiteContent().data?.home);
  const { available, muted, badge, link, blocked } = cardState(product);
  const cartItem = items.find((item) => item.product._id === product._id);
  const stock = stockLabel(product.unitStock ?? product.stock, lowStockAt, product.preorder);
  const StockIcon = STOCK_ICONS[stock.state];
  const unit = hasChoices(product) ? `${product.optionCount} options · ${product.unit}` : `Per ${product.unit}`;

  return (
    <article data-variant={variant} data-sponsored={sponsored || undefined} className="product-card group relative flex flex-col min-w-0 rounded-2xl border border-app-border bg-white p-2 sm:p-2.5 transition-all duration-300 hover:border-app-green/20 hover:shadow-lg hover:shadow-app-green/5 motion-safe:hover:-translate-y-0.5">
      <div className="card-photo">
      <Link
        to={productPath(product)}
        aria-label={`View ${product.name}`}
        className="product-card-photo relative block aspect-square rounded-xl bg-[#f4f5f0] overflow-hidden"
      >
        <img
          src={sizedImage(product.image, 480)}
          alt={product.name}
          loading="lazy"
          decoding="async"
          width={320}
          height={320}
          className={`w-full h-full object-contain p-4 sm:p-6 transition-transform duration-500 motion-safe:group-hover:scale-105 ${muted ? "opacity-50 grayscale" : ""}`}
        />
        <div className="product-card-badges absolute top-2 left-2 right-2 flex items-start justify-between gap-1">
          {sponsored ? <span className="product-card-sponsored">Sponsored</span>
            : variant === "home-new" ? <span className="home-product-new">New</span>
            : !variant && product.isOrganic ? <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-ui-caption font-semibold text-app-green"><Leaf className="size-3" aria-hidden="true" />Organic</span>
            : <span />}
          {product.discount > 0 && product.originalPrice > product.price && (
            <span className="product-card-discount">-{product.discount}%</span>
          )}
        </div>
        {link === "Order" && <span className="product-card-order">{badge}</span>}
      </Link>
      <WishlistButton product={product} />
      </div>

      <div className="product-card-body flex flex-col flex-1 px-1.5 pt-3 pb-1">
        <div className="product-card-meta flex items-center justify-between gap-2 text-ui-caption text-app-text-light">
          <span className="product-card-unit truncate">{unit}</span>
          {product.reviewCount > 0 && (
            <span className="inline-flex shrink-0 items-center gap-1" aria-label={`Rated ${product.rating} out of 5 from ${product.reviewCount} reviews`}>
              <Star className="size-3.5 text-amber-600 fill-amber-500" aria-hidden="true" />
              <span className="font-medium text-gray-700">{product.rating}</span>
            </span>
          )}
        </div>
        <Link to={productPath(product)} className="product-card-name mt-1.5 text-app-green hover:text-app-orange-dark">
          <h3 className="line-clamp-2 min-h-10">{product.name}</h3>
        </Link>
        {product.seller && <p className="product-card-seller">Sold by <VendorLink seller={product.seller} /></p>}

        <div className="product-card-buy mt-auto pt-3 flex flex-col gap-2">
          <div className="product-card-prices min-w-0">
            <p className="product-card-price text-ui-card font-semibold text-app-green leading-none wrap-anywhere">
              {pricePrefix(product)}{formatPrice(product.price)}
            </p>
            {product.originalPrice > product.price && (
              <p className="product-card-original text-ui-caption text-app-text-light line-through mt-1">
                <span className="sr-only">Was </span>{formatPrice(product.originalPrice)}
              </p>
            )}
          </div>
          <p className="product-card-stock" data-state={stock.state}>
            <StockIcon aria-hidden="true" />{stock.text}
          </p>

          {product.checkoutAvailable === false ? (
            <span className="text-ui-caption text-app-text-light">Online checkout unavailable</span>
          ) : link ? (
            <Link
              to={productPath(product)}
              aria-label={link === "Order" ? `Order ${product.name} (pre-order)` : `Choose an option for ${product.name}`}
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
                aria-label={`Decrease ${product.name} quantity`}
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
                aria-label={`Increase ${product.name} quantity`}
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
