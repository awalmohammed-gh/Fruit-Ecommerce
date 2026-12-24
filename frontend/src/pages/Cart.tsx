/**
 * The basket page (/cart). Feature: cart and checkout.
 *
 * Shows the customer's one GreenFarm basket (the server cart, useCart) as one list, in the order things were added, with
 * a summary beside it and two rows of products below: Recently Viewed and Top Selling.
 *
 * Who sells each product is not shown here (the owner's decision, 2026-12-24), and nothing is lost by that: the server
 * knows every product's seller, and at checkout it makes each seller's own order and works out the delivery from there
 * (backend services/oneCheckout.ts). Pre-orders say on their line when they are expected, because they come later.
 *
 * Parts (components/cart): CartLine, CartSummary, CartSuggestions.
 * Props: none. State: none of its own (everything comes from CartContext, which also saves the changes).
 * Loading: a status line while the cart loads. Error: the cart's error with a Retry. Empty: an invitation to shop.
 * Prices and totals shown are the server's; quantities are capped by the server's maxQuantity for each line
 * (utils/orderLimits.ts).
 */
import { Link } from "react-router-dom";
import { ArrowRight, ChevronRight, ShoppingBasket, Truck } from "lucide-react";
import { useCart } from "../context/CartContext";
import CartLine from "../components/cart/CartLine";
import CartSuggestions from "../components/cart/CartSuggestions";
import CartSummary from "../components/cart/CartSummary";
import { savingsOf } from "../components/cart/cartShared";
import { useSiteContent } from "../hooks/useSiteContent";
import { homeSettings } from "../utils/homeSections";
import { lineKey } from "../utils/sellingOptions";
import "./cart.css";

const Cart = () => {
  const { items, cartTotals, cartCount, cartTotal, updateQuantity, removeFromCart, loading, saving, error, refresh } = useCart();
  const { lowStockAt } = homeSettings(useSiteContent().data?.home);
  const preorders = items.some((item) => item.mode === "preorder");

  return (
    <>
      <div className="store-container basket-page">
        <nav aria-label="Breadcrumb" className="basket-breadcrumb">
          <Link to="/">Home</Link>
          <ChevronRight aria-hidden="true" />
          <span aria-current="page">Cart</span>
        </nav>
        {error && (
          <p role="alert" className="basket-error">
            {error} <button type="button" onClick={refresh} disabled={saving}>Retry</button>
          </p>
        )}
        {/* min-h-dvh while loading: the footer stays below the fold instead of showing, then jumping away. */}
        {loading ? (
          <p role="status" className="py-12 text-center min-h-dvh">Loading your cart…</p>
        ) : items.length ? (
          <div className="basket-layout">
            <section aria-labelledby="cart-heading" className="basket-items">
              <header>
                <h1 id="cart-heading">Cart <span role="status" aria-label={`${cartCount} ${cartCount === 1 ? "item" : "items"}`}>({cartCount})</span></h1>
              </header>
              <ul>
                {items.map((item) => <CartLine key={lineKey(item)} item={item} lowStockAt={lowStockAt} onQuantity={updateQuantity} onRemove={removeFromCart} />)}
              </ul>
              <p className="basket-note">
                <Truck aria-hidden="true" />
                <span>Delivered to your door, and you pay on delivery.{preorders && " Pre-ordered items come later, in their own delivery."}</span>
              </p>
            </section>
            <CartSummary count={cartCount} subtotal={cartTotals?.subtotal ?? cartTotal} savings={savingsOf(items)} />
          </div>
        ) : (
          <section className="basket-empty">
            <span><ShoppingBasket aria-hidden="true" /></span>
            <h1>Your cart is empty</h1>
            <p>Start with fresh fruit, or restock your everyday favourites.</p>
            <Link to="/products" className="basket-checkout">Start shopping <ArrowRight aria-hidden="true" /></Link>
          </section>
        )}
      </div>
      {!loading && <CartSuggestions />}
    </>
  );
};
export default Cart;
