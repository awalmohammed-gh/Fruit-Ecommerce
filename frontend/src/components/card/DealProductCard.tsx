/**
 * Product card for the Flash Deals page (pages/FlashDeals.tsx). Feature: promotions and discovery.
 * Props: product, a public listing that includes its discount, seller and checkoutAvailable.
 * Puts the discount first, shows "Sold by <seller>" with a store icon (VendorLink), and uses useCart() for the add button and
 * quantity stepper. Listings whose seller can't take online orders yet show a note instead of cart controls.
 * A product with several selling options shows "From" its lowest price and "Choose option", which opens its page.
 * With nothing in stock but a pre-order open, the button says "Order" and opens its page.
 * Loading and empty states belong to the parent page.
 * State: none of its own; the cart line comes from CartContext. Reusable for any discounted listing.
 */
import { Link } from "react-router-dom";
import { Leaf, Minus, Plus, ShoppingCart, Star, Store } from "lucide-react";
import VendorLink from "../common/VendorLink";
import WishlistButton from "../wishlist/WishlistButton";
import { useCart } from "../../context/CartContext";
import type { Product } from "../../types";
import { productPath, sizedImage } from "../../utils/links";
import { maxQuantity } from "../../utils/orderLimits";
import { pricePrefix } from "../../utils/sellingOptions";
import { cardState } from "../../utils/preorders";

const money = (value: number) => value.toLocaleString("en-GH", {style:"currency",currency:"GHS"});

export default function DealProductCard({product}:{product:Product}) {
  const { items, addToCart, updateQuantity, saving } = useCart();
  const item = items.find(line => line.product._id === product._id);
  const { available, link, blocked, expected } = cardState(product);
  return <article className="deal-card">
    <div className="card-photo"><Link to={productPath(product)} className="deal-card-photo" aria-label={`View ${product.name}`}>
      <img src={sizedImage(product.image,480)} alt={product.name} loading="lazy" decoding="async" width="320" height="200" />
      <div className="deal-card-badges"><span className="deal-card-discount">-{product.discount}%</span>{product.isOrganic && <span className="deal-card-organic"><Leaf size={14} aria-hidden="true" />Organic</span>}</div>
    </Link><WishlistButton product={product} /></div>
    <div className="deal-card-content">
      <Link to={productPath(product)} className="deal-card-name"><h3>{product.name}</h3></Link>
      {product.seller && <p className="deal-card-seller"><Store aria-hidden="true" /><span>Sold by</span><VendorLink seller={product.seller} /></p>}
      {product.reviewCount > 0 && <p className="inline-flex items-center gap-1 text-ui-caption"><Star className="size-3.5 fill-amber-500 text-amber-600" aria-hidden="true" /><span aria-label={`${product.rating} out of 5 from ${product.reviewCount} reviews`}>{product.rating} ({product.reviewCount})</span></p>}
      <div className="deal-card-prices"><strong>{pricePrefix(product)}{money(product.price)}</strong><s>{money(product.originalPrice)}</s></div>
      <p className="deal-card-saving">You save {money(Math.max(0,product.originalPrice-product.price))}</p>
      {expected && <p className="text-ui-caption">{expected}</p>}
      {product.checkoutAvailable === false ? <p className="text-ui-caption">Online checkout unavailable</p> : link ? <Link to={productPath(product)} className="deal-card-add" aria-label={link === "Order" ? `Order ${product.name} (pre-order)` : `Choose an option for ${product.name}`}>{link}</Link> : item ? <div className="deal-card-quantity" role="group" aria-label={`${product.name} quantity in cart`}>
        <button type="button" disabled={saving} onClick={() => updateQuantity(item,item.quantity-1)} aria-label={`Decrease ${product.name} quantity`}><Minus size={16} /></button>
        <output aria-live="polite">{item.quantity}</output>
        <button type="button" disabled={saving || item.quantity >= maxQuantity(product, item)} onClick={() => updateQuantity(item,item.quantity+1)} aria-label={`Increase ${product.name} quantity`}><Plus size={16} /></button>
      </div> : <button type="button" className="deal-card-add" disabled={!available || saving} onClick={() => addToCart(product)} aria-label={available ? `Add ${product.name} to cart` : `${product.name}: ${blocked.toLowerCase()}`}><ShoppingCart size={17} aria-hidden="true" />{available ? "Add to Cart" : blocked}</button>}
    </div>
  </article>;
}
