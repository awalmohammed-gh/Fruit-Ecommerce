/**
 * The basket page (/cart). Feature: cart and checkout.
 *
 * Shows the customer's one GreenFarm basket (the server cart, useCart) with quantity steppers, removal and a summary.
 * Vendor checkout: the lines sit under their sellers (sellerGroups, in the server's order), each seller with its own
 * subtotal from the server and its own "Checkout <seller>" button (/checkout/<slug>). Each seller is checked out
 * separately and gets its own order; the other sellers' items stay in the basket. Delivery depends on the address,
 * so it is shown at checkout. With one seller the page looks as it did before, apart from the button's wording.
 *
 * Props: none. State: none of its own (everything comes from CartContext). Hooks: useCart.
 * API calls: none directly; CartContext changes the server cart.
 * Loading: a status line while the cart loads. Error: the cart's error with a Retry. Empty: an invitation to shop.
 * Not reusable: one page. Prices and totals shown are the server's; quantities are capped by the server's
 * maxQuantity for each line (utils/orderLimits.ts).
 */
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Leaf,
  Minus,
  Plus,
  ShoppingBasket,
  Store,
  Trash2,
  Truck,
} from "lucide-react";
import { useCart } from "../context/CartContext";
import { productPath, sizedImage, vendorPath } from "../utils/links";
import type { SellerSummary } from "../utils/sellerGroups";
import "./cart.css";
import { GREENFARM_SLUG, maxQuantity } from "../utils/orderLimits";

const money = (value: number) =>
  value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });
/** The seller's own checkout page. */
const checkoutPath = (seller: SellerSummary) =>
  `/checkout/${encodeURIComponent(seller.slug)}`;

const Cart = () => {
  const {
    items,
    sellerGroups,
    cartTotals,
    cartCount,
    cartTotal,
    updateQuantity,
    removeFromCart,
    loading,
    saving,
    error,
    refresh,
  } = useCart();
  const savings = items.reduce(
    (total, item) =>
      total +
      Math.max(0, item.product.originalPrice - item.product.price) *
        item.quantity,
    0,
  );
  const several = sellerGroups.length > 1;
  // Seller headings only when they tell the shopper something: several sellers, or one that isn't GreenFarm.
  const headings =
    several ||
    sellerGroups.some((group) => group.seller.slug !== GREENFARM_SLUG);
  const subtotal = cartTotals?.subtotal ?? cartTotal;
  const only = sellerGroups.length === 1 ? sellerGroups[0] : undefined;

  return (
    <div className="store-container py-7 sm:py-10 text-app-green">
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-2 text-ui-caption text-app-text-light mb-7"
      >
        <Link to="/">Home</Link>
        <ChevronRight className="size-3" aria-hidden="true" />
        <span aria-current="page">Your basket</span>
      </nav>
      {error && (
        <p
          role="alert"
          className="mb-4 rounded-xl bg-red-50 p-4 text-ui-body text-red-700"
        >
          {error}{" "}
          <button
            type="button"
            onClick={refresh}
            disabled={saving}
            className="font-semibold underline"
          >
            Retry
          </button>
        </p>
      )}
      <header className="flex flex-wrap justify-between items-end gap-4 mb-8">
        <div>
          <p className="text-ui-caption font-semibold tracking-[0.18em] text-app-orange-dark mb-3">
            GOOD THINGS, ALL IN ONE PLACE
          </p>
          <h1 className="font-serif text-ui-page tracking-tight">
            Your basket.
          </h1>
          <p
            role="status"
            aria-live="polite"
            className="text-ui-body text-app-text-light mt-3"
          >
            {cartCount
              ? `${cartCount} ${cartCount === 1 ? "item" : "items"} for your next good meal.`
              : "A little fresh is waiting for you."}
          </p>
        </div>
        <Link
          to="/products"
          className="inline-flex items-center gap-2 text-ui-button font-medium hover:text-app-orange-dark"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Keep shopping
        </Link>
      </header>
      {/* min-h-dvh while loading: the footer stays below the fold instead of showing, then jumping away. */}
      {loading ? (
        <p role="status" className="py-12 text-center min-h-dvh">
          Loading your basket…
        </p>
      ) : items.length ? (
        <div className="basket-layout">
          <section aria-label="Items in your cart" className="basket-items">
            {several && (
              <p className="basket-sellers-note">
                <Store className="size-4 shrink-0" aria-hidden="true" />
                Your basket has items from {sellerGroups.length} sellers. Each
                seller is checked out separately and sends its own order, with
                its own delivery fee. Your other items stay here until you check
                them out.
              </p>
            )}
            <div className="basket-column-headings text-ui-caption uppercase tracking-widest text-app-text-light">
              <span>In your basket</span>
              <span>Quantity</span>
              <span className="text-right">Item total</span>
            </div>
            <div className="basket-seller-list">
              {sellerGroups.map((group) => (
                <section
                  key={group.seller.slug}
                  aria-label={
                    headings ? `From ${group.seller.name}` : undefined
                  }
                  className="basket-seller"
                >
                  {headings && (
                    <div className="basket-seller-heading">
                      <h2 className="text-ui-card">
                        <Store className="size-4" aria-hidden="true" />
                        <span className="text-app-text-light font-normal">
                          From
                        </span>{" "}
                        <Link
                          to={vendorPath(group.seller.slug)}
                          className="hover:text-app-orange-dark underline-offset-4 hover:underline"
                        >
                          {group.seller.name}
                        </Link>
                      </h2>
                    </div>
                  )}
                  <ul className="rounded-2xl border border-app-border bg-white divide-y divide-app-border">
                    {group.items.map((item) => {
                      const { product, quantity } = item;
                      return (
                        <li key={product._id} className="basket-item-row">
                          <div className="flex gap-4 items-center min-w-0">
                            <Link
                              to={productPath(product)}
                              aria-label={`View ${product.name}`}
                              className="size-20 sm:size-24 shrink-0 rounded-xl bg-[#f3f2e8] p-2"
                            >
                              <img
                                src={sizedImage(product.image, 192)}
                                alt=""
                                width={96}
                                height={96}
                                className="w-full h-full object-contain"
                              />
                            </Link>
                            <div className="min-w-0">
                              <Link
                                to={productPath(product)}
                                className="hover:text-app-orange-dark"
                              >
                                <h3 className="text-ui-card">{product.name}</h3>
                              </Link>
                              <p className="text-ui-caption text-app-text-light mt-1.5">
                                {money(product.price)} / {product.unit}
                              </p>
                              {product.isOrganic && (
                                <span className="inline-flex gap-1 items-center text-ui-caption text-green-700 mt-2">
                                  <Leaf className="size-3" aria-hidden="true" />
                                  Organic
                                </span>
                              )}
                              {item.maxQuantity === 0 && (
                                <p className="text-ui-caption text-red-700 mt-2">
                                  Out of stock. Remove it to check out.
                                </p>
                              )}
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => removeFromCart(product._id)}
                                aria-label={`Remove ${product.name} from cart`}
                                className="flex items-center gap-1.5 text-ui-button text-app-text-light hover:text-red-700 mt-2"
                              >
                                <Trash2
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
                                Remove
                              </button>
                            </div>
                          </div>
                          <div className="basket-item-actions">
                            <div
                              role="group"
                              aria-label={`Quantity of ${product.name}`}
                              className="inline-flex w-fit items-center rounded-xl border border-app-border bg-app-cream/40"
                            >
                              <button
                                type="button"
                                disabled={saving}
                                aria-label={
                                  quantity === 1
                                    ? `Remove ${product.name}`
                                    : `Decrease ${product.name} quantity`
                                }
                                onClick={() =>
                                  updateQuantity(product._id, quantity - 1)
                                }
                                className="size-11 flex-center rounded-l-xl hover:bg-green-50"
                              >
                                <Minus
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
                              </button>
                              <output
                                className="min-w-7 text-center text-ui-body font-semibold"
                                aria-live="polite"
                              >
                                {quantity}
                              </output>
                              <button
                                type="button"
                                aria-label={`Increase ${product.name} quantity`}
                                disabled={
                                  saving ||
                                  quantity >= maxQuantity(product, item)
                                }
                                onClick={() =>
                                  updateQuantity(product._id, quantity + 1)
                                }
                                className="size-11 flex-center rounded-r-xl hover:bg-green-50 disabled:opacity-30 disabled:cursor-not-allowed"
                              >
                                <Plus className="size-3.5" aria-hidden="true" />
                              </button>
                            </div>
                            <div className="text-right">
                              <p className="text-ui-body font-semibold">
                                {money(
                                  item.lineTotal ?? product.price * quantity,
                                )}
                              </p>
                              {product.originalPrice > product.price && (
                                <p className="text-ui-caption text-app-text-light line-through mt-1">
                                  {money(product.originalPrice * quantity)}
                                </p>
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {several && (
                    <div className="basket-seller-footer">
                      {group.totals && (
                        <dl className="basket-seller-totals">
                          <div>
                            <dt>{group.seller.name} subtotal</dt>
                            <dd>{money(group.totals.subtotal)}</dd>
                          </div>
                        </dl>
                      )}
                      <Link
                        to={checkoutPath(group.seller)}
                        className="basket-seller-checkout"
                      >
                        Checkout {group.seller.name}{" "}
                        <ArrowRight className="size-4" aria-hidden="true" />
                      </Link>
                    </div>
                  )}
                </section>
              ))}
            </div>
            <div className="flex gap-3 items-start mt-5 text-ui-caption text-app-text-light leading-relaxed">
              <Truck
                className="size-4 shrink-0 text-app-green"
                aria-hidden="true"
              />
              <p>
                {several
                  ? "Each seller's order is delivered separately and paid in cash to its rider. Delivery and tax are shown at each checkout."
                  : "Your groceries, delivered to your door. Delivery and tax are shown at checkout."}
              </p>
            </div>
          </section>
          <aside
            aria-labelledby="cart-summary-heading"
            className="basket-summary rounded-2xl border border-app-border bg-[#f0f1e6] p-6 sm:p-7"
          >
            <p className="text-ui-caption tracking-widest text-app-text-light font-semibold mb-3">
              READY WHEN YOU ARE
            </p>
            <h2
              id="cart-summary-heading"
              className="font-serif text-ui-section mb-6"
            >
              Basket summary
            </h2>
            <div className="flex justify-between gap-3 text-ui-body mb-4">
              <span className="text-app-text-light">
                Subtotal ({cartCount} {cartCount === 1 ? "item" : "items"})
              </span>
              <span className="font-semibold">{money(subtotal)}</span>
            </div>
            {several && (
              <ul className="grid gap-2 mb-4 text-ui-caption">
                {sellerGroups.map(
                  (group) =>
                    group.totals && (
                      <li
                        key={group.seller.slug}
                        className="flex justify-between gap-3"
                      >
                        <span className="text-app-text-light">
                          {group.seller.name}
                        </span>
                        <span>{money(group.totals.subtotal)}</span>
                      </li>
                    ),
                )}
              </ul>
            )}
            {savings > 0 && (
              <p className="text-ui-caption rounded-lg bg-white/70 px-3 py-3 mb-4 text-green-800">
                A little extra goodness: you save{" "}
                <strong>{money(savings)}</strong> on this basket.
              </p>
            )}
            <p className="text-ui-caption text-app-text-light leading-relaxed border-t border-app-green/10 pt-4">
              {several
                ? "Check out each seller with its own Checkout button. Delivery to your address, tax and stock are checked at each checkout."
                : "Delivery fees and tax will be calculated at checkout."}
            </p>
            {only && (
              <Link
                to={checkoutPath(only.seller)}
                className="flex items-center justify-center gap-3 bg-app-green text-white rounded-xl px-4 py-3.5 mt-6 text-ui-button font-semibold hover:bg-app-green-light"
              >
                Checkout {only.seller.name}{" "}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            )}
            <Link
              to="/products"
              className="flex items-center justify-center py-3 mt-2 text-ui-button font-medium hover:text-app-orange-dark"
            >
              Add a few more favourites
            </Link>
          </aside>
        </div>
      ) : (
        <section className="rounded-3xl border border-app-border bg-white text-center px-6 py-16 sm:py-20">
          <div className="size-20 rounded-full bg-[#f0f1e6] flex-center mx-auto mb-6">
            <ShoppingBasket className="size-8" aria-hidden="true" />
          </div>
          <h2 className="font-serif text-ui-section">
            Your basket has room for good things.
          </h2>
          <p className="text-ui-body text-app-text-light mt-3 mb-7">
            Start with fresh fruit, or restock your everyday favourites.
          </p>
          <Link
            to="/products"
            className="inline-flex items-center gap-3 px-6 py-3 rounded-full bg-app-green text-white text-ui-button font-semibold"
          >
            Explore the market{" "}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </section>
      )}
    </div>
  );
};
export default Cart;
