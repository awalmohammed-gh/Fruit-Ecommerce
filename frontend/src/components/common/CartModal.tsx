/**
 * The cart drawer: a modal dialog opened from the header and after Add to Cart. Feature: cart and checkout.
 * Props: none. State: none of its own; reads and changes the server cart through useCart, and the delivery and tax
 * rules through usePricing (fetched only once the drawer opens). Reusable: mounted once by the layout.
 * Loading/error/empty: the cart's error with Retry, and an empty state with "Keep Shopping".
 * All lines are one list that doesn't name sellers, as on the basket page. When the basket will be more than one order
 * (several sellers, or pre-orders beside goods in stock), the total is the server's before delivery: the fee depends on
 * who shares a rider to the customer's address, so it is shown at checkout. Otherwise the drawer estimates delivery and tax.
 * "Keep Shopping" closes the window and "View full cart" opens the basket page.
 * The main button opens the one checkout for the whole basket (/checkout, pages/Checkout.tsx); each seller still
 * receives its own order. A pre-ordered line says when it is expected.
 */
import { useNavigate } from "react-router-dom";
import { usePricing } from "../../hooks/usePricing";
import { useEffect, useRef } from "react";
import { useCart } from "../../context/CartContext";
import { maxQuantity } from "../../utils/orderLimits";
import { sizedImage } from "../../utils/links";
import { lineKey } from "../../utils/sellingOptions";
import { shortExpected } from "../../utils/preorders";
import { taxLabel } from "../../utils/commission";
import { CHECKOUT_PATH } from "../cart/cartShared";
import {
  ArrowRightIcon,
  MinusIcon,
  PlusIcon,
  ShoppingBag,
  ShoppingBagIcon,
  TrashIcon,
  TruckIcon,
  XIcon,
} from "lucide-react";

const CartModal = () => {
  const {
    items,
    sellerGroups,
    cartTotals,
    updateQuantity,
    removeFromCart,
    cartCount,
    cartTotal,
    isCartOpen,
    setIsCartOpen,
    saving,
    error,
    refresh,
  } = useCart();
  const navigate = useNavigate();
  // Only fetched once the cart is opened.
  const { pricing, estimate } = usePricing(isCartOpen);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isCartOpen || !dialog) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [isCartOpen]);

  // An estimate from the server's pricing rules; checkout confirms the exact amounts.
  const several = sellerGroups.length > 1;
  // One seller: an estimate with the standard delivery fee for each product. Several sellers: each region can have its
  // own fee and pre-orders come apart, so only checkout can say; the total here is the server's, before delivery.
  const estimated = estimate(cartTotal, new Set(items.map((item) => item.product._id)).size);
  const totals = several ? cartTotals && { tax: cartTotals.tax, total: cartTotals.total - cartTotals.deliveryFee, toFreeDelivery: 0 } : estimated;
  const deliveryFee = several ? null : estimated?.deliveryFee ?? null;

  return (
      <dialog
        ref={dialogRef}
        aria-labelledby="cart-modal-title"
        onClose={() => setIsCartOpen(false)}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (event.target === event.currentTarget && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) setIsCartOpen(false);
        }}
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-2xl max-h-[calc(100dvh-2rem)] border-0 p-0 rounded-3xl bg-white text-app-text shadow-2xl overflow-hidden open:flex flex-col backdrop:bg-black/45 backdrop:backdrop-blur-sm"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 sm:p-6 border-b border-app-border bg-white shrink-0">
          <div className="flex items-center gap-2">
            <div className="p-1.5 bg-app-green/10 rounded-full">
              <ShoppingBag className="size-5 text-app-green" />
            </div>
            <h2 id="cart-modal-title" className="font-serif text-ui-section text-app-green">Your Cart</h2>
            <span className="px-2.5 py-0.5 text-ui-caption font-bold bg-app-orange-dark text-white rounded-full">
              {cartCount} {cartCount === 1 ? "item" : "items"}
            </span>
          </div>
          <button
            type="button"
            aria-label="Close cart"
            onClick={() => setIsCartOpen(false)}
            className="size-11 flex-center rounded-full hover:bg-gray-100 transition-colors"
          >
            <XIcon className="size-5 text-gray-500" />
          </button>
        </div>

        {/* Items Container */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-4 overscroll-contain">
          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-ui-body text-red-700">{error} <button type="button" onClick={refresh} disabled={saving} className="font-semibold underline">Retry</button></p>}
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="p-4 bg-gray-50 rounded-full mb-4">
                <ShoppingBagIcon className="size-16 text-app-border" />
              </div>
              <p className="text-ui-card font-semibold text-gray-800 mb-1">
                Your cart is empty
              </p>
              <p className="text-ui-body text-app-text-light mb-6">
                Looks like you haven't added any items yet
              </p>
              <button
                onClick={() => setIsCartOpen(false)}
                className="px-6 py-2.5 bg-app-green text-white rounded-xl hover:bg-green-800 transition-all duration-300"
              >
                Keep Shopping
              </button>
            </div>
          ) : (
            items.map((item) => (
              <div
                className="flex gap-3 bg-linear-to-r from-app-cream/50 to-app-cream/30 rounded-xl p-3 hover:shadow-md transition-all duration-300 group"
                key={lineKey(item)}
              >
                <img
                  src={sizedImage(item.product.image, 128)}
                  alt={item.product.name}
                  width={64}
                  height={64}
                  loading="lazy"
                  decoding="async"
                  className="size-16 rounded-lg object-cover shrink-0 shadow-sm"
                />
                <div className="flex-1 min-w-0">
                  <h3 className="text-ui-card text-gray-800 truncate group-hover:text-app-green transition-colors duration-300">
                    {item.product.name}
                  </h3>
                  <p className="text-ui-caption text-app-text-light mt-0.5">
                    {item.product.price.toLocaleString("en-GH", {
                      style: "currency",
                      currency: "GHS",
                    })}{" "}
                    / {item.product.unit}
                  </p>
                  {item.mode === "preorder" && item.product.preorder && <p className="text-ui-caption text-app-green mt-0.5">Pre-order, expected {shortExpected(item.product.preorder)}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-y-2 mt-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={`Decrease quantity of ${item.product.name}, ${item.product.unit}`}
                        className="size-7 rounded-lg bg-white border border-app-border flex-center hover:bg-app-green hover:border-app-green hover:text-white transition-all duration-300 active:scale-95"
                        onClick={() =>
                          updateQuantity(item, item.quantity - 1)
                        }
                      >
                        <MinusIcon className="size-3" />
                      </button>
                      <span className="text-ui-body font-semibold text-gray-800 w-6 text-center">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase quantity of ${item.product.name}, ${item.product.unit}`}
                        disabled={item.quantity >= maxQuantity(item.product, item)}
                        className="size-7 rounded-lg bg-white border border-app-border flex-center hover:bg-app-green hover:border-app-green hover:text-white transition-all duration-300 active:scale-95"
                        onClick={() =>
                          updateQuantity(item, item.quantity + 1)
                        }
                      >
                        <PlusIcon className="size-3" />
                      </button>
                    </div>
                    <div className="ml-auto flex items-center gap-2">
                      <span className="text-ui-body font-semibold text-app-orange-dark">
                        {(item.product.price * item.quantity).toLocaleString(
                          "en-GH",
                          {
                            style: "currency",
                            currency: "GHS",
                          },
                        )}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${item.product.name}, ${item.product.unit}, from cart`}
                        onClick={() => removeFromCart(item)}
                        className="p-1.5 text-app-text-light hover:text-red-500 hover:bg-red-50 rounded-lg transition-all duration-300"
                      >
                        <TrashIcon className="size-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        {items.length > 0 && (
          <div className="p-5 sm:p-6 border-t border-app-border bg-white shrink-0">
            <div className="space-y-3">
              <div className="flex justify-between text-ui-body">
                <span className="text-app-text-light">Subtotal</span>
                <span className="font-semibold text-gray-800">
                  {cartTotal.toLocaleString("en-GH", {
                    style: "currency",
                    currency: "GHS",
                  })}
                </span>
              </div>

              <div className="flex justify-between text-ui-body">
                <span className="text-app-text-light">Delivery Fee</span>
                <span className="font-semibold">
                  {deliveryFee === null ? (
                    <span className="text-app-text-light text-ui-caption">At checkout</span>
                  ) : deliveryFee === 0 ? (
                    <span className="text-green-600 bg-green-50 px-2 py-0.5 rounded-full text-ui-caption">
                      Free
                    </span>
                  ) : (
                    <span className="text-gray-800">
                      {deliveryFee.toLocaleString("en-GH", {
                        style: "currency",
                        currency: "GHS",
                      })}
                    </span>
                  )}
                </span>
              </div>

              {totals && totals.tax > 0 && (
                <div className="flex justify-between text-ui-body">
                  <span className="text-app-text-light">{taxLabel(pricing?.taxRate)}</span>
                  <span className="font-semibold text-gray-800">
                    {totals.tax.toLocaleString("en-GH", { style: "currency", currency: "GHS" })}
                  </span>
                </div>
              )}

              {totals && deliveryFee !== null && deliveryFee > 0 && pricing?.freeDeliveryEnabled !== false && (
                <div className="bg-orange-50 rounded-lg p-2 text-center">
                  <p className="text-ui-caption text-app-orange-dark flex items-center gap-2">
                    <TruckIcon className="size-4"/> Add GHS {totals.toFreeDelivery.toFixed(2)} more
                    for free delivery
                  </p>
                </div>
              )}

              <div className="flex justify-between text-ui-body font-semibold pt-3 border-t border-app-border">
                <span className="text-gray-800">Total{several && <span className="font-normal text-app-text-light"> before delivery</span>}</span>
                <span className="text-app-orange-dark text-ui-body">
                  {(totals?.total ?? cartTotal).toLocaleString("en-GH", {
                    style: "currency",
                    currency: "GHS",
                  })}
                </span>
              </div>

              <button
                onClick={() => {
                  setIsCartOpen(false);
                  navigate(CHECKOUT_PATH);
                }}
                className="w-full py-3.5 bg-app-orange-dark text-white font-semibold rounded-xl hover:bg-orange-800 transition-all duration-300 flex-center gap-2 active:scale-[0.98] shadow-lg hover:shadow-xl group"
              >
                Proceed to checkout
                <ArrowRightIcon className="size-4 group-hover:translate-x-1 transition-transform duration-300" />
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setIsCartOpen(false)} className="min-h-11 rounded-xl border border-app-green/20 px-2 font-semibold text-app-green hover:bg-green-50">
                  Keep Shopping
                </button>
                <button type="button" onClick={() => { setIsCartOpen(false); navigate("/cart"); }} className="min-h-11 rounded-xl border border-app-green/20 px-2 font-semibold text-app-green hover:bg-green-50">
                  View full cart
                </button>
              </div>
            </div>
          </div>
        )}
      </dialog>
  );
};

export default CartModal;
