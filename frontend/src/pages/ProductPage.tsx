import { Link, useNavigate, useParams } from "react-router-dom";
import { useCart } from "../context/CartContext";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Product } from "../types";
import { productsApi } from "../frontApisRoute/products";
import { useResource } from "../hooks/useResource";
import { useStoreCategories } from "../hooks/useStoreCategories";
import Loading from "../components/card/Loading";
import { Check, ChevronDown, ChevronRight, CircleAlert, CircleCheck, CircleX, Leaf, Lock, Minus, Package, Plus, ShieldCheck, ShoppingBag, ShoppingCart, Snowflake, Star, Truck, type LucideIcon } from "lucide-react";
import RelatedProduct from "../components/common/RelatedProduct";
import ReviewsSection from "../components/common/ReviewsSection";
import ProductGallery from "../components/product/ProductGallery";
import { usePricing } from "../hooks/usePricing";
import "./product.css";
import { motion } from "motion/react";
import { ease, fadeUp, revealOnScroll, stagger } from "../components/common/motion";
import { categoryPath, productPath } from "../utils/links";
import { NotFoundView } from "./NotFound";
import { MAX_PER_PRODUCT, maxQuantity } from "../utils/orderLimits";

const MotionLink = motion.create(Link);

const currency = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });

// The description's comma-separated benefits ("Sweet and crunchy, Good for eyesight, ...") as a list.
const benefitsOf = (description: string) => description.split(/,\s*/).map((part) => part.trim().replace(/\.$/, "")).filter(Boolean)
  .map((part) => part[0]!.toUpperCase() + part.slice(1));

// One collapsible information panel. Closed panels are inert, so their content isn't reachable by keyboard.
function InfoPanel({ icon: Icon, title, children, onOpen }: { icon: LucideIcon; title: string; children: ReactNode; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="pd-panel" data-open={open}>
      <h3>
        <button type="button" className="pd-panel-toggle" aria-expanded={open} aria-controls={id} onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}>
          <Icon aria-hidden="true" />{title}<ChevronDown aria-hidden="true" />
        </button>
      </h3>
      <div id={id} role="region" aria-label={title} className="pd-panel-body" inert={!open}>
        <div className="pd-panel-inner"><div className="pd-panel-content">{children}</div></div>
      </div>
    </div>
  );
}

const ProductDetails = ({ product, onReviewChanged }: { product: Product; onReviewChanged: () => void }) => {
  const { items, addToCart, updateQuantity, removeFromCart, setIsCartOpen } = useCart();
  const [deliveryOpened, setDeliveryOpened] = useState(false);
  const { pricing } = usePricing(deliveryOpened);
  const [quantity, setQuantity] = useState(1);
  const cartItem = items.find((item) => item.product._id === product._id);
  const displayQuantity = cartItem?.quantity ?? quantity;
  const available = product.stock > 0;
  const lowStock = available && product.stock < 10;
  const { categories, nameOf } = useStoreCategories();
  const category = categories.find((item) => item.slug === product.category);
  const categoryName = category?.name || nameOf(product.category);
  // Products whose category is disabled or not set up link to the shop instead of a missing page.
  const categoryLink = category ? categoryPath(product.category) : "/products";
  const onSale = product.originalPrice > product.price;
  const benefits = benefitsOf(product.description);
  const changeQuantity = (value: number) => {
    if (cartItem) {
      if (value <= 0) removeFromCart(product._id);
      else updateQuantity(product._id, Math.min(maxQuantity(product), value));
    } else setQuantity(Math.max(1, Math.min(maxQuantity(product), value)));
  };
  const primaryAction = () => (cartItem ? setIsCartOpen(true) : addToCart(product, quantity));
  const primaryLabel = !available ? "Out of stock" : cartItem ? "View your cart" : "Add to cart";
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

      <div className="pd-grid">
        <motion.div className="pd-gallery" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.6, ease }}>
          <ProductGallery product={product} />
        </motion.div>

        {/* Details: each block fades up in reading order. */}
        <motion.div className="pd-info" initial="hidden" animate="show" variants={stagger(0.06, 0.1)}>
          <MotionLink variants={fadeUp} to={categoryLink} className="pd-chip"><Leaf aria-hidden="true" />{categoryName}</MotionLink>
          <motion.h1 variants={fadeUp} className="pd-title">{product.name}</motion.h1>
          {product.rating > 0 && (
            <motion.a variants={fadeUp} href="#product-reviews" className="pd-rating">
              <span className="flex gap-0.5" aria-hidden="true">
                {[1, 2, 3, 4, 5].map((star) => <Star key={star} className={`size-4 ${star <= Math.round(product.rating) ? "fill-amber-500 text-amber-600" : "text-[#d9d4cc] fill-[#d9d4cc]"}`} />)}
              </span>
              <strong>{product.rating}</strong><span>({product.reviewCount} review{product.reviewCount === 1 ? "" : "s"})</span>
            </motion.a>
          )}
          <motion.p variants={fadeUp} className="pd-lede">{product.description}</motion.p>

          <motion.div variants={fadeUp}>
            <div className="pd-rule" />
            <div className="pd-price">
              <span className="pd-price-now">{currency(product.price)}</span>
              {onSale && <span className="pd-price-was"><span className="sr-only">Was </span>{currency(product.originalPrice)}</span>}
              {onSale && <span className="pd-save">Save {currency(product.originalPrice - product.price)} ({product.discount}%)</span>}
            </div>
            {!available ? <p className="pd-stock out"><CircleX aria-hidden="true" />Currently out of stock</p>
              : lowStock ? <p className="pd-stock low"><CircleAlert aria-hidden="true" />Only {product.stock} left. Order soon</p>
              : <p className="pd-stock in"><CircleCheck aria-hidden="true" />In stock and ready for delivery</p>}
            <div className="pd-rule" />
          </motion.div>

          <motion.div variants={fadeUp}>
            <div className="pd-buy">
              <span className="pd-buy-label" id="quantity-label">Quantity<span className="sr-only">{cartItem ? " in your cart" : ""}</span></span>
              <div role="group" aria-labelledby="quantity-label" className="pd-stepper">
                <button type="button" aria-label={cartItem && displayQuantity === 1 ? "Remove from cart" : "Decrease quantity"} onClick={() => changeQuantity(displayQuantity - 1)} disabled={!available || (!cartItem && displayQuantity <= 1)}><Minus aria-hidden="true" /></button>
                <output aria-live="polite">{displayQuantity}</output>
                <button type="button" aria-label="Increase quantity" onClick={() => changeQuantity(displayQuantity + 1)} disabled={!available || displayQuantity >= maxQuantity(product)}><Plus aria-hidden="true" /></button>
              </div>
              <button type="button" onClick={primaryAction} disabled={!available} className="pd-add">
                {cartItem ? <Check aria-hidden="true" /> : <ShoppingCart aria-hidden="true" />}
                <span>
                  {primaryLabel}
                  {/* Re-keyed on quantity so the running total ticks when it changes. */}
                  {available && <motion.span key={displayQuantity} className="pd-add-total inline-block" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>&nbsp;– {total}</motion.span>}
                </span>
              </button>
            </div>
            {displayQuantity >= maxQuantity(product) && available && <p role="status" className="pd-limit">{product.stock > MAX_PER_PRODUCT ? `Up to ${MAX_PER_PRODUCT} per order.` : `You've selected all ${product.stock} available.`}</p>}
            <div className="pd-rule" />
          </motion.div>

          <motion.div variants={fadeUp} className="pd-perks">
            <div className="pd-perk"><Truck aria-hidden="true" /><div><p>Delivered to your doorstep</p><p>Delivery fees shown at checkout.</p></div></div>
            <div className="pd-perk"><ShieldCheck aria-hidden="true" /><div><p>Fresh &amp; quality assured</p><p>Sourced from trusted farms.</p></div></div>
            {product.isOrganic
              ? <div className="pd-perk"><Leaf aria-hidden="true" /><div><p>Certified organic</p><p>Grown the natural way.</p></div></div>
              : <div className="pd-perk"><Lock aria-hidden="true" /><div><p>Secure payment</p><p>Pay safely &amp; conveniently.</p></div></div>}
          </motion.div>

          <motion.div variants={fadeUp} className="pd-panels">
            <InfoPanel icon={Leaf} title="About this product">
              {benefits.length > 1
                ? <ul>{benefits.map((benefit) => <li key={benefit}><Check aria-hidden="true" />{benefit}</li>)}</ul>
                : <p>{product.description}</p>}
            </InfoPanel>
            <InfoPanel icon={Package} title="Product information">
              <dl className="pd-facts">
                <dt>Category</dt><dd>{categoryName}</dd>
                <dt>Unit</dt><dd>{product.unit}</dd>
                <dt>Organic</dt><dd>{product.isOrganic ? "Yes" : "No"}</dd>
                <dt>Availability</dt><dd>{available ? `${product.stock} in stock` : "Out of stock"}</dd>
              </dl>
            </InfoPanel>
            {product.storage && <InfoPanel icon={Snowflake} title="Storage instructions"><p className="whitespace-pre-line">{product.storage}</p></InfoPanel>}
            <InfoPanel icon={Truck} title="Delivery information" onOpen={() => setDeliveryOpened(true)}>
              {pricing ? (
                <ul>
                  <li><Check aria-hidden="true" />Free delivery on orders over {currency(pricing.freeDeliveryOver)}.</li>
                  <li><Check aria-hidden="true" />Orders below that pay a flat {currency(pricing.deliveryFee)} delivery fee.</li>
                  <li><Check aria-hidden="true" />We deliver across Accra, and the exact total is confirmed at checkout.</li>
                </ul>
              ) : <p>Delivery fees are shown at checkout.</p>}
            </InfoPanel>
          </motion.div>
        </motion.div>

        <motion.div {...revealOnScroll} variants={fadeUp} id="product-reviews" className="pd-reviews">
          <ReviewsSection productId={product._id} onChanged={onReviewChanged} />
        </motion.div>
      </div>

      <RelatedProduct category={product.category} excludeId={product._id} />

      {/* Mobile sticky purchase bar */}
      <motion.div initial={{ y: "100%" }} animate={{ y: 0 }} transition={{ duration: 0.45, ease, delay: 0.3 }} className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-app-border bg-white/95 backdrop-blur px-4 py-3">
        <div className="max-w-7xl mx-auto flex items-center gap-3">
          <div className="min-w-0">
            <p className="text-ui-card font-semibold text-app-green leading-none">{total}</p>
            <p className="text-ui-caption text-app-text-light mt-1">{displayQuantity} × {product.unit}</p>
          </div>
          <button type="button" onClick={primaryAction} disabled={!available} className="ml-auto min-h-12 inline-flex items-center justify-center gap-2 rounded-full bg-app-green text-white font-semibold text-ui-button px-6 hover:bg-app-green-light disabled:opacity-40 disabled:cursor-not-allowed">
            <ShoppingBag className="size-4" aria-hidden="true" />{primaryLabel}
          </button>
        </div>
      </motion.div>
    </div>
  );
};

const ProductPage = () => {
  // :id is the readable slug (/products/cheese-200g) or, for older links, the database ID.
  const { id } = useParams();
  const navigate = useNavigate();
  useEffect(() => { window.scrollTo(0, 0); }, [id]);
  const alias = useRef<Awaited<ReturnType<typeof productsApi.get>> | null>(null);
  const result = useResource(id ? `product:${id}` : null, async () => {
    const cached = alias.current;
    if (cached && cached.product.slug === id) return cached;
    return productsApi.get(id!);
  });
  const loadedProduct = result.data?.product;
  const matchesRoute = loadedProduct && (loadedProduct._id === id || loadedProduct.slug === id);
  const product = (!result.loading && !result.error) || matchesRoute ? loadedProduct : undefined;
  const missing = result.error && /not found|invalid/i.test(result.error);
  // Older ID links move to the readable address, so there is one address per product.
  const readable = product ? productPath(product) : null;
  useEffect(() => {
    if (!result.loading && !result.error && readable && readable !== `/products/${id}`) {
      alias.current = result.data;
      navigate(readable, { replace: true });
    } else if (!result.loading) {
      alias.current = null;
    }
  }, [readable, id, navigate, result.data, result.error, result.loading]);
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
