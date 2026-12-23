/**
 * Product card for catalogue grids: browse, search (pages/Product.tsx) and vendor profiles
 * (pages/MarketplaceVendors.tsx). Feature: marketplace discovery. Reusable within those grids.
 * Props: product, a public listing that includes its seller and checkoutAvailable; sponsored (the label, only for paid boosts).
 * Uses useCart() for the add button and quantity stepper. Shows the seller with VendorLink. When the seller
 * can't take online orders yet (checkoutAvailable === false), the cart controls are replaced with a note; the
 * server enforces the same rule. Out-of-stock items stay visible but can't be added.
 * A product with several selling options shows "From" its lowest price and "Choose option", which opens its page.
 * With nothing in stock but a pre-order open, it says "Pre-order" and when the goods are expected; the "Order" button opens its page.
 * Stock line (2026-12-22, the same as the home cards): the stock of the option the price is for, as the seller entered
 * it less what orders took: "18 in stock", "Only 3 left" (at or under the admin's low-stock level, 5 by default),
 * "Out of stock" or the pre-order's state, as words with an icon. Every card has it, so the prices and buttons of a
 * row stay in line. Information only: the basket and checkout check stock again on the server.
 * Loading and empty states belong to the parent grid.
 */
import { Link } from "react-router-dom";
import { CircleAlert, CircleCheck, CircleX, Clock, Leaf, Minus, Plus, ShoppingCart, Star } from "lucide-react";
import VendorLink from "../common/VendorLink";
import WishlistButton from "../wishlist/WishlistButton";
import { useCart } from "../../context/CartContext";
import type { Product } from "../../types";
import { maxQuantity } from "../../utils/orderLimits";
import { productPath, sizedImage } from "../../utils/links";
import { pricePrefix } from "../../utils/sellingOptions";
import { cardState } from "../../utils/preorders";
import { useSiteContent } from "../../hooks/useSiteContent";
import { homeSettings } from "../../utils/homeSections";
import { stockLabel, type StockState } from "../../utils/stockLabel";
import "./productCard.css";

const STOCK_ICONS: Record<StockState, typeof CircleCheck> = { in: CircleCheck, low: CircleAlert, out: CircleX, preorder: Clock, closed: CircleX };
const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

export default function CatalogProductCard({ product, showSeller = true, sponsored = false }: { product: Product; showSeller?: boolean; sponsored?: boolean }) {
  const { items, addToCart, updateQuantity, saving } = useCart();
  const item = items.find(line => line.product._id === product._id);
  const { available, muted, badge, link, blocked, expected } = cardState(product);
  const { lowStockAt } = homeSettings(useSiteContent().data?.home);
  const stock = stockLabel(product.unitStock ?? product.stock, lowStockAt, product.preorder);
  const StockIcon = STOCK_ICONS[stock.state];
  return <article className={`catalog-card${muted ? " is-unavailable" : ""}`}>
    <div className="card-photo"><Link to={productPath(product)} className="catalog-card-image" aria-label={`View ${product.name}`}>
      <img src={sizedImage(product.image, 480)} alt={product.name} width="320" height="280" loading="lazy" decoding="async" />
      <div className="catalog-badges">
        {product.discount > 0 ? <span className="catalog-discount">-{product.discount}%</span> : <span />}
        {product.isOrganic && <span className="catalog-organic"><Leaf size={16} aria-hidden="true" /> Organic</span>}
      </div>
      {badge && <span className={`catalog-stock-label${muted ? "" : " is-preorder"}`}>{badge}</span>}
    </Link><WishlistButton product={product} /></div>
    <div className="catalog-card-content">
      {sponsored && <p className="catalog-sponsored">Sponsored</p>}
      <Link to={productPath(product)} className="catalog-product-name"><h2>{product.name}</h2></Link>
      {showSeller && product.seller && <VendorLink seller={product.seller} />}
      {product.reviewCount > 0 && <p className="inline-flex items-center gap-1 text-ui-caption"><Star className="size-3.5 fill-amber-500 text-amber-600" aria-hidden="true" /><span aria-label={`${product.rating} out of 5 from ${product.reviewCount} reviews`}>{product.rating} ({product.reviewCount})</span></p>}
      <div className="catalog-prices"><p>{pricePrefix(product)}{money(product.price)}</p><span>{product.originalPrice > product.price ? <s>{money(product.originalPrice)}</s> : <span aria-hidden="true">&nbsp;</span>}</span></div>
      <p className="product-card-stock catalog-stock" data-state={stock.state}><StockIcon aria-hidden="true" />{stock.text}</p>
      {expected && <p className="text-ui-caption">{expected}</p>}
      {product.checkoutAvailable === false ? <p className="text-ui-caption">Online checkout unavailable</p> : link ? <Link to={productPath(product)} className="catalog-add" aria-label={link === "Order" ? `Order ${product.name} (pre-order)` : `Choose an option for ${product.name}`}>{link}</Link> : item ? <div className="catalog-quantity" role="group" aria-label={`${product.name} quantity in cart`}>
        <button type="button" disabled={saving} onClick={() => updateQuantity(item, item.quantity - 1)} aria-label={`Decrease ${product.name} quantity`}><Minus size={18} /></button>
        <output aria-live="polite">{item.quantity}</output>
        <button type="button" disabled={saving || item.quantity >= maxQuantity(product, item)} onClick={() => updateQuantity(item, item.quantity + 1)} aria-label={`Increase ${product.name} quantity`}><Plus size={18} /></button>
      </div> : <button type="button" className="catalog-add" disabled={!available || saving} onClick={() => addToCart(product)} aria-label={available ? `Add ${product.name} to cart` : `${product.name}: ${blocked.toLowerCase()}`}><ShoppingCart size={18} aria-hidden="true" />{available ? "Add to cart" : blocked}</button>}
    </div>
  </article>;
}
