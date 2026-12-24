/**
 * The checkout page. Feature: cart and checkout.
 * - /checkout: the whole cart, placed once (the cart's button).
 * - /checkout/:vendorSlug, with ?mode=preorder for pre-orders: only that seller's lines ("Buy now" on a product page and
 *   older links). The rest stays in the cart, and the page says so.
 *
 * One page since 2026-12-24 (it was three steps on two different pages): the address, the items with how they are
 * delivered, and the payment, beside a summary with the Place order button. Like the cart it doesn't name sellers; the
 * server still makes one order for each of them, and the order pages show who sold what.
 *
 * Parts (components/Checkout): CheckoutAddress, CheckoutItems, CheckoutPayment, CheckoutSummary. What the page knows and
 * does is in hooks/useCheckout.ts.
 * Loading: a status line for the cart, "Calculating…" for amounts. Errors, above the cards: the cart's with Retry,
 * changed items with "Update my cart", an address GreenFarm can't deliver to, prices that couldn't be read with Try
 * again, and an order that wasn't placed. Empty: an invitation to shop.
 */
import type { ReactNode } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowRight, ChevronRight, ShoppingBasket } from "lucide-react";
import CheckoutAddress from "../components/Checkout/CheckoutAddress";
import CheckoutItems from "../components/Checkout/CheckoutItems";
import CheckoutPayment from "../components/Checkout/CheckoutPayment";
import CheckoutSummary from "../components/Checkout/CheckoutSummary";
import { useCheckout } from "../hooks/useCheckout";
import { usePricing } from "../hooks/usePricing";
import { problemText, undeliverable } from "../utils/oneCheckout";
import { checkoutPath, type SaleMode } from "../utils/preorders";
import { lineKey } from "../utils/sellingOptions";
import "./checkout.css";

export default function Checkout() {
  const { vendorSlug } = useParams();
  const [params] = useSearchParams();
  const mode: SaleMode = vendorSlug && params.get("mode") === "preorder" ? "preorder" : "now";
  const named = params.get("seller");
  // An older /checkout?seller= link: on to that seller's own checkout.
  if (!vendorSlug && named) return <Navigate to={checkoutPath(named)} replace />;
  // Another seller is another checkout: a fresh address choice and a fresh checkout key.
  return <CheckoutPage key={`${vendorSlug ?? ""}:${mode}`} slug={vendorSlug ?? null} mode={mode} />;
}

const count = (items: { quantity: number }[]) => items.reduce((sum, item) => sum + item.quantity, 0);
const units = (number: number) => `${number} ${number === 1 ? "item" : "items"}`;

/** The page's one message when there is nothing to check out. */
function Nothing({ title, text, to, action }: { title: string; text: string; to: string; action: string }) {
  return (
    <section className="checkout-card checkout-empty">
      <span><ShoppingBasket aria-hidden="true" /></span>
      <h1>{title}</h1>
      <p>{text}</p>
      <Link to={to} className="checkout-primary">{action} <ArrowRight aria-hidden="true" /></Link>
    </section>
  );
}

function CheckoutPage({ slug, mode }: { slug: string | null; mode: SaleMode }) {
  const checkout = useCheckout(slug, mode);
  const { cart, items, quote, problems } = checkout;
  const { pricing, mobileMoney } = usePricing(items.length > 0);
  const page = (content: ReactNode) => (
    <div className="store-container checkout-page">
      <nav aria-label="Breadcrumb" className="checkout-breadcrumb">
        <Link to="/">Home</Link><ChevronRight aria-hidden="true" />
        <Link to="/cart">Cart</Link><ChevronRight aria-hidden="true" />
        <span aria-current="page">Checkout</span>
      </nav>
      {content}
    </div>
  );

  // min-h-dvh: the footer stays below the fold instead of showing, then jumping away.
  if (cart.loading) return page(<p role="status" className="py-12 text-center min-h-dvh">Loading your cart…</p>);
  if (cart.error) return page(<div className="checkout-alert is-error" role="alert"><p>{cart.error}</p><button type="button" onClick={cart.refresh}>Retry</button></div>);
  if (!cart.items.length) return page(<Nothing title="Your cart is empty" text="Add some fresh groceries before checking out." to="/products" action="Start shopping" />);
  if (!items.length) return page(<Nothing title="These items aren't in your cart any more" text="They may have been removed or bought already. Your other items are still in your cart." to="/cart" action="Go to your cart" />);

  const left = count(cart.items) - count(items);
  const missed = quote ? undeliverable(quote) : [];
  return page(<>
    <h1>Checkout</h1>
    {left > 0 && <p className="checkout-part">You're buying {units(count(items))}. The other {units(left)} stay in your cart. <Link to="/checkout">Check out everything</Link></p>}
    <div className="checkout-layout">
      <div className="checkout-main">
        {problems.length > 0 && (
          <div className="checkout-alert" role="alert">
            <h2><AlertTriangle aria-hidden="true" /> Some items in your cart changed</h2>
            <ul>{problems.map((problem) => <li key={lineKey({ product: { _id: problem.productId }, variant: problem.variantId })}>{problemText(problem)}</li>)}</ul>
            <button type="button" disabled={cart.saving} onClick={checkout.fixCart}>Update my cart</button>
          </div>
        )}
        {missed.length > 0 && <div className="checkout-alert is-error" role="alert"><p>GreenFarm can't deliver {missed.join(", ")} to {quote?.delivery?.region} yet. Choose another delivery address, or remove {missed.length === 1 ? "it" : "them"} from your cart.</p></div>}
        {checkout.pricesError && <div className="checkout-alert is-error" role="alert"><p>We couldn't check current prices: {checkout.pricesError}</p><button type="button" onClick={checkout.reloadPrices}>Try again</button></div>}
        {checkout.orderError && <div className="checkout-alert is-error" role="alert"><p>{checkout.orderError}</p></div>}
        <CheckoutAddress address={checkout.address} onChoose={checkout.chooseAddress} instructions={checkout.instructions} onInstructions={checkout.setInstructions} disabled={checkout.placing} />
        <CheckoutItems quote={quote} calculating={checkout.calculating} noAddress={checkout.noAddress} />
        <CheckoutPayment mobileMoney={mobileMoney} />
      </div>
      <CheckoutSummary checkout={checkout} count={count(items)} pricing={pricing} />
    </div>
  </>);
}
