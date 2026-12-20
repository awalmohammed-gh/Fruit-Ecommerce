/**
 * The basket page (/cart). Feature: cart and checkout.
 *
 * Shows the customer's one GreenFarm basket (the server cart, useCart) with quantity steppers, removal and a summary.
 * Vendor checkout: the lines sit under their sellers (sellerGroups, in the server's order), each seller with its own
 * subtotal from the server and its own "Checkout <seller>" button (/checkout/<slug>). Each seller is checked out
 * separately and gets its own order; the other sellers' items stay in the basket. Delivery depends on the address,
 * so it is shown at checkout. With one seller the page looks as it did before, apart from the button's wording.
 *
 * Pre-orders: goods that still have to come are a separate part under their seller, with their own checkout button,
 * because they become a separate order that arrives later.
 *
 * Phase 15: the page only arranges the basket; the parts live in components/cart: CartSellerGroup (one seller's
 * lines, subtotal and checkout button), CartLine (one product with its quantity stepper) and CartSummary (the panel).
 *
 * Props: none. State: none of its own (everything comes from CartContext). Hooks: useCart.
 * API calls: none directly; CartContext changes the server cart.
 * Loading: a status line while the cart loads. Error: the cart's error with a Retry. Empty: an invitation to shop.
 * Not reusable: one page. Prices and totals shown are the server's; quantities are capped by the server's
 * maxQuantity for each line (utils/orderLimits.ts).
 */
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, ChevronRight, ShoppingBasket, Store, Truck } from "lucide-react";
import { useCart } from "../context/CartContext";
import CartSellerGroup from "../components/cart/CartSellerGroup";
import CartSummary from "../components/cart/CartSummary";
import { groupKey } from "../components/cart/cartShared";
import "./cart.css";
import { GREENFARM_SLUG } from "../utils/orderLimits";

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
  // Parts with their own checkout: one per seller, and one more for a seller's pre-orders.
  const several = sellerGroups.length > 1;
  const sellers = new Set(sellerGroups.map((group) => group.seller.slug)).size;
  const preorders = sellerGroups.some((group) => group.mode === "preorder");
  // Seller headings only when they tell the shopper something: several sellers, or one that isn't GreenFarm.
  const headings =
    several ||
    sellerGroups.some((group) => group.seller.slug !== GREENFARM_SLUG);
  const subtotal = cartTotals?.subtotal ?? cartTotal;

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
                <span>
                  {sellers > 1 && `Your basket has items from ${sellers} sellers. Each seller is checked out separately and sends its own order, with its own delivery fee. `}
                  {preorders && "Pre-orders arrive later, so they are checked out on their own, with their own delivery fee. "}
                  Your other items stay here until you check them out.
                </span>
              </p>
            )}
            <div className="basket-column-headings text-ui-caption uppercase tracking-widest text-app-text-light">
              <span>In your basket</span>
              <span>Quantity</span>
              <span className="text-right">Item total</span>
            </div>
            <div className="basket-seller-list">
              {sellerGroups.map((group) => (
                <CartSellerGroup key={groupKey(group)} group={group} headings={headings} several={several}
                  saving={saving} onQuantity={updateQuantity} onRemove={removeFromCart} />
              ))}
            </div>
            <div className="flex gap-3 items-start mt-5 text-ui-caption text-app-text-light leading-relaxed">
              <Truck
                className="size-4 shrink-0 text-app-green"
                aria-hidden="true"
              />
              <p>
                {several
                  ? "Each order is delivered separately, and you pay its rider on delivery. Delivery and tax are shown at each checkout."
                  : "Your groceries, delivered to your door. Delivery and tax are shown at checkout."}
              </p>
            </div>
          </section>
          <CartSummary groups={sellerGroups} count={cartCount} subtotal={subtotal} savings={savings} several={several} />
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
