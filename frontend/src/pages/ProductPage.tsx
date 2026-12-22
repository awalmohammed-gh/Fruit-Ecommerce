/**
 * The product detail page (/products/:id). Feature: storefront.
 * Loads one public listing by ID or slug. Shows a loading screen, then "Product not found" for a missing
 * or unavailable listing.
 * Product page redesign (laid out like the supplied reference): three columns on large screens:
 * - the photos (ProductGallery);
 * - the details: category, name, description, rating and unit, price with the saving, stock, quantity with Add to cart,
 *   "Buy now" (adds the quantity, then opens that seller's checkout);
 * - the "Sold by" card (SellerCard) with the seller's logo, location, store link and real catalogue figures, and the
 *   "Report this listing" link (Phase 10) under it.
 * Below them: the information tabs (ProductTabs: description and key benefits, specifications and storage, delivery and
 * returns), Customer Reviews (ReviewsSection) and two product rows (ProductShelves: more from this seller, and you may
 * also like). Tablets show the photos and details side by side with the seller card below; phones show one column.
 * A product sold in several ways (selling options) shows VariantPicker under the price: the price, saving, stock,
 * quantity, total and cart actions follow the option chosen. The page opens on the option whose price the card showed,
 * or the one named by ?option= (links from the basket). After that only the shopper changes it: an option that sells
 * out stays chosen and can't be bought, and one the seller withdraws leaves nothing chosen, with a note.
 * An option on pre-order has no stock: PreorderTerms shows when its goods are expected, until when it can be pre-ordered and
 * what the customer agrees to, and "Pre-order now" opens the seller's pre-order checkout.
 * The quantity picker, Add to cart and Buy now appear only when the seller can take online orders (checkoutAvailable);
 * otherwise a note explains that online checkout is unavailable.
 * Phase 11: independent sellers' listings can be bought once marketplace checkout is on. Since 2026-12-22 every
 * listing shows its real stock ("18 in stock", "Only 3 left" at or below the admin's level); the quantity limit comes
 * from the cart line when the product is in the cart (utils/orderLimits.ts maxQuantity).
 * Recently Viewed (2026-12-22): a page open for 1.5 seconds is remembered (utils/recentlyViewed.ts): on the account
 * when signed in, otherwise in this browser only.
 */
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useCart } from "../context/CartContext";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import { recordView } from "../utils/recentlyViewed";
import { useEffect, useRef, useState } from "react";
import type { Product } from "../types";
import { productsApi } from "../frontApisRoute/products";
import { useResource } from "../hooks/useResource";
import { useStoreCategories } from "../hooks/useStoreCategories";
import Loading from "../components/card/Loading";
import { Check, ChevronRight, CircleAlert, CircleCheck, CircleX, Leaf, Minus, Package, Plus, ShoppingBag, ShoppingCart, Star } from "lucide-react";
import ReviewsSection from "../components/common/ReviewsSection";
import ProductGallery from "../components/product/ProductGallery";
import ProductTabs from "../components/product/ProductTabs";
import ProductShelves from "../components/product/ProductShelves";
import SellerCard from "../components/product/SellerCard";
import WishlistButton from "../components/wishlist/WishlistButton";
import VariantPicker from "../components/product/VariantPicker";
import PreorderTerms from "../components/product/PreorderTerms";
import { activeOptions, startingOption, withOption } from "../utils/sellingOptions";
import "./product.css";
import * as m from "motion/react-m";
import { ease, fadeUp, revealOnScroll, stagger } from "../components/common/motion";
import { categoryPath, productPath } from "../utils/links";
import { NotFoundView } from "./NotFound";
import ReportListing from "../components/product/ReportListing";
import { MAX_PER_PRODUCT, maxQuantity } from "../utils/orderLimits";
import { useSiteContent } from "../hooks/useSiteContent";
import { homeSettings } from "../utils/homeSections";
import { checkoutPath as checkoutAddress, preorderClosedText } from "../utils/preorders";

const MotionLink = m.create(Link);

const currency = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

/**
 * Everything below the breadcrumb for one loaded product.
 * @param listing the public listing (with its seller summary and checkoutAvailable).
 * @param onReviewChanged reloads the product after a review is saved, so its rating updates.
 */
const ProductDetails = ({ product: listing, onReviewChanged }: { product: Product; onReviewChanged: () => void }) => {
  const params = new URLSearchParams(useLocation().search);
  // ?review=1 (from a delivered order's "Write a review"): open the review form straight away.
  const startReview = params.get("review") === "1";
  const navigate = useNavigate();
  const { items, addToCart, updateQuantity, removeFromCart, setIsCartOpen } = useCart();
  const signedIn = !!useCustomerAuth().user;
  // Remembered for Recently Viewed once the shopper has stayed a moment (a quick bounce doesn't count).
  useEffect(() => {
    const timer = window.setTimeout(() => { void recordView(listing._id, signedIn).catch(() => undefined); }, 1500);
    return () => window.clearTimeout(timer);
  }, [listing._id, signedIn]);
  const [quantity, setQuantity] = useState(1);
  // Set once when the page opens, then only by the shopper.
  const [optionId, setOptionId] = useState(() => params.get("option") ?? startingOption(activeOptions(listing))?._id);
  const options = activeOptions(listing);
  const several = options.length > 1;
  // With a single option there is nothing to choose, whatever an older link says.
  const option = several ? options.find((entry) => entry._id === optionId) : options[0];
  // From here on, the product as it reads with the chosen option: its price, unit, discount and stock.
  const product = option ? withOption(listing, option) : { ...listing, stock: 0 };
  const cartItem = option && items.find((item) => item.product._id === product._id && (item.variant ?? product._id) === option._id);
  // The public catalogue can show a listing before order placement is available for its seller.
  const checkoutAvailable = product.checkoutAvailable !== false;
  // Its goods still have to come: pre-ordered instead of bought, and only while the pre-order is open.
  const preorder = option && product.stock <= 0 ? product.preorder : undefined;
  const available = product.stock > 0 || preorder?.state === "open";
  // Every seller's real stock is shown (since 2026-12-22); "Only 3 left" at or below the admin's low-stock level.
  const { lowStockAt } = homeSettings(useSiteContent().data?.home);
  const lowStock = product.stock > 0 && product.stock <= lowStockAt;
  const limit = maxQuantity(product, cartItem);
  // The quantity picked for one option may be more than another has.
  const displayQuantity = cartItem?.quantity ?? Math.max(1, Math.min(quantity, limit));
  const { categories, nameOf } = useStoreCategories();
  const category = categories.find((item) => item.slug === product.category);
  const categoryName = category?.name || nameOf(product.category);
  // Products whose category is disabled or not set up link to the shop instead of a missing page.
  const categoryLink = category ? categoryPath(product.category) : "/products";
  const onSale = product.originalPrice > product.price;
  const changeQuantity = (value: number) => {
    if (cartItem) {
      if (value <= 0) removeFromCart(cartItem);
      else updateQuantity(cartItem, Math.min(limit, value));
    } else setQuantity(Math.max(1, Math.min(limit, value)));
  };
  // Only named when there was something to choose: the server adds a product's only option by itself.
  const variantId = several ? option?._id : undefined;
  const primaryAction = () => (cartItem ? setIsCartOpen(true) : addToCart(product, displayQuantity, undefined, variantId));
  const primaryLabel = !option ? "Choose an option" : !available ? (preorder && preorderClosedText(preorder)) || "Out of stock" : cartItem ? "View your cart" : "Add to cart";
  // Buy now: this seller's checkout, after adding the chosen quantity (already in the basket: straight there).
  // Signed out, it asks to sign in like Add to cart does, then adds the item.
  const checkoutPath = product.seller ? checkoutAddress(product.seller.slug, preorder ? "preorder" : "now") : "/checkout";
  const buyNow = () => (cartItem ? navigate(checkoutPath) : addToCart(product, displayQuantity, () => navigate(checkoutPath), variantId));
  const total = currency(product.price * displayQuantity);

  return (
    <div className="pd">
      <nav aria-label="Breadcrumb" className="pd-crumbs">
        <Link to="/">Home</Link>
        <ChevronRight aria-hidden="true" />
        <Link to="/products">Products</Link>
        <ChevronRight aria-hidden="true" />
        <Link to={categoryLink}>{categoryName}</Link>
        <ChevronRight aria-hidden="true" />
        <span aria-current="page">{product.name}</span>
      </nav>

      <div className="pd-top">
        <m.div className="pd-gallery" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.6, ease }}>
          <ProductGallery product={listing.stock > 0 ? { ...product, stock: listing.stock } : { ...product, preorder: preorder?.state === "open" ? preorder : listing.preorder }} />
        </m.div>

        {/* Details: each block fades up in reading order. */}
        <m.div className="pd-info" initial="hidden" animate="show" variants={stagger(0.06, 0.1)}>
          <MotionLink variants={fadeUp} to={categoryLink} className="pd-chip"><Leaf aria-hidden="true" />{categoryName}</MotionLink>
          <m.h1 variants={fadeUp} className="pd-title">{product.name}</m.h1>
          {product.description && <m.p variants={fadeUp} className="pd-lede">{product.description}</m.p>}
          <m.div variants={fadeUp} className="pd-meta">
            <a href="#product-reviews" className="pd-rating">
              <Star aria-hidden="true" data-empty={product.reviewCount === 0} />
              {product.reviewCount > 0
                ? <><strong>{product.rating.toFixed(1)}</strong><span>({product.reviewCount} review{product.reviewCount === 1 ? "" : "s"})</span></>
                : <span>No reviews yet</span>}
            </a>
            <span className="pd-meta-rule" aria-hidden="true" />
            <span className="pd-unit"><Package aria-hidden="true" />{option ? `Per ${product.unit}` : `${options.length} options`}</span>
          </m.div>

          <m.div variants={fadeUp} className="pd-price">
            <span className="pd-price-now">{!option && "From "}{currency(product.price)}</span>
            {onSale && <span className="pd-price-was"><span className="sr-only">Was </span>{currency(product.originalPrice)}</span>}
            {onSale && <span className="pd-save">Save {currency(product.originalPrice - product.price)} ({product.discount}%)</span>}
          </m.div>
          {several && <m.div variants={fadeUp}>
            <VariantPicker options={options} chosen={option?._id} onChoose={setOptionId} lowStockAt={lowStockAt} />
          </m.div>}
          <m.div variants={fadeUp} aria-live="polite">
            {preorder ? <PreorderTerms preorder={preorder} seller={product.seller?.name ?? "GreenFarm"} />
              : !option ? <p className="pd-stock low" role="status"><CircleAlert aria-hidden="true" />The option you picked is no longer sold. Choose another one.</p>
              : !available ? <p className="pd-stock out"><CircleX aria-hidden="true" />{several ? `${product.unit} is out of stock` : "Currently out of stock"}</p>
              : lowStock ? <p className="pd-stock low"><CircleAlert aria-hidden="true" />Only {product.stock} left. Order soon</p>
              : <p className="pd-stock in"><CircleCheck aria-hidden="true" />In stock ({product.stock} available)</p>}
          </m.div>

          {checkoutAvailable ? <m.div variants={fadeUp} className="pd-purchase">
            <div className="pd-buy">
              <span className="pd-buy-label" id="quantity-label">Quantity<span className="sr-only">{cartItem ? " in your cart" : ""}</span></span>
              <div role="group" aria-labelledby="quantity-label" className="pd-stepper">
                <button type="button" aria-label={cartItem && displayQuantity === 1 ? "Remove from cart" : "Decrease quantity"} onClick={() => changeQuantity(displayQuantity - 1)} disabled={!available || (!cartItem && displayQuantity <= 1)}><Minus aria-hidden="true" /></button>
                <output aria-live="polite">{displayQuantity}</output>
                <button type="button" aria-label="Increase quantity" onClick={() => changeQuantity(displayQuantity + 1)} disabled={!available || displayQuantity >= limit}><Plus aria-hidden="true" /></button>
              </div>
              <button type="button" onClick={primaryAction} disabled={!available} className="pd-add">
                {cartItem ? <Check aria-hidden="true" /> : <ShoppingCart aria-hidden="true" />}{primaryLabel}
              </button>
            </div>
            <button type="button" onClick={buyNow} disabled={!available} className="pd-buy-now">{preorder ? "Pre-order now" : "Buy now"}</button>
            {displayQuantity >= limit && available && <p role="status" className="pd-limit">{preorder ? `Up to ${limit} per customer.` : limit >= MAX_PER_PRODUCT ? `Up to ${MAX_PER_PRODUCT} per order.` : `You've selected all ${limit} available.`}</p>}
          </m.div> : <m.p variants={fadeUp} className="pd-unavailable">Online checkout is currently unavailable for this seller.</m.p>}
          <m.div variants={fadeUp}><WishlistButton product={product} labelled /></m.div>
        </m.div>

        <m.aside className="pd-aside" aria-label="Seller" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.15, ease }}>
          {product.seller ? <SellerCard seller={product.seller}><ReportListing product={product} seller={product.seller} /></SellerCard>
            : <ReportListing product={product} seller={product.seller} />}
        </m.aside>
      </div>

      <m.div {...revealOnScroll} variants={fadeUp}>
        <ProductTabs product={option ? product : listing} options={options} categoryName={categoryName} checkoutAvailable={checkoutAvailable} />
      </m.div>

      <m.div {...revealOnScroll} variants={fadeUp} id="product-reviews" className="pd-reviews">
        <ReviewsSection productId={product._id} onChanged={onReviewChanged} startWriting={startReview} />
      </m.div>

      <ProductShelves product={listing} />

      {/* Mobile sticky purchase bar */}
      {checkoutAvailable && <div className="store-purchase-bar lg:hidden fixed inset-x-0 z-35 border-t border-app-border bg-white/95 backdrop-blur px-4 py-3">
        <div className="max-w-7xl mx-auto flex items-center gap-3">
          <div className="min-w-0">
            <p className="text-ui-card font-semibold text-app-green leading-none">{total}</p>
            <p className="text-ui-caption text-app-text-light mt-1 truncate">{displayQuantity} × {product.unit}</p>
          </div>
          <button type="button" onClick={primaryAction} disabled={!available} className="ml-auto min-h-12 inline-flex items-center justify-center gap-2 rounded-full bg-app-green text-white font-semibold text-ui-button px-6 hover:bg-app-green-light disabled:opacity-40 disabled:cursor-not-allowed">
            <ShoppingBag className="size-4" aria-hidden="true" />{primaryLabel}
          </button>
        </div>
      </div>}
    </div>
  );
};

const ProductPage = () => {
  // :id is the readable slug (/products/cheese-200g) or, for older links, the database ID.
  const { id } = useParams();
  const navigate = useNavigate();
  const { search, hash } = useLocation();
  const alias = useRef<Awaited<ReturnType<typeof productsApi.get>> | null>(null);
  const result = useResource(id ? `product:${id}` : null, async () => {
    const cached = alias.current;
    if (cached && cached.product.slug === id) return cached;
    return productsApi.get(id!);
  });
  const loadedProduct = result.data?.product;
  const matchesRoute = loadedProduct && (loadedProduct._id === id || loadedProduct.slug === id);
  const product = (!result.loading && !result.error) || matchesRoute ? loadedProduct : undefined;
  // Decided by the status, not the wording, so rewording a message can never change which page shows.
  const missing = result.errorStatus === 404 || result.errorStatus === 400;
  // Older ID links move to the readable address, so there is one address per product.
  const readable = product ? productPath(product) : null;
  useEffect(() => {
    if (!result.loading && !result.error && readable && readable !== `/products/${id}`) {
      alias.current = result.data;
      // Keeping ?review=1 and #product-reviews, so a link to the reviews still lands there.
      navigate({ pathname: readable, search, hash }, { replace: true });
    } else if (!result.loading) {
      alias.current = null;
    }
  }, [readable, id, navigate, search, hash, result.data, result.error, result.loading]);
  if (!product && !result.error) return <Loading />;
  if (!product && !missing) return (
    <div role="alert" className="max-w-lg mx-auto px-6 py-24 text-center">
      <h1 className="font-serif text-ui-page text-app-green">We couldn't load this product</h1>
      <p className="text-ui-body text-app-text-light mt-3 mb-6">{result.error}</p>
      <button type="button" onClick={result.reload} className="inline-flex gap-2 items-center rounded-full bg-app-green text-white px-6 py-3 text-ui-button font-semibold hover:bg-app-green-light">Try again</button>
    </div>
  );
  if (!product) return <NotFoundView title="Product not found" text="This product may no longer be available. Explore the shop for more fresh finds." />;
  return <ProductDetails key={product._id} product={product} onReviewChanged={result.reload} />;
};
export default ProductPage;
