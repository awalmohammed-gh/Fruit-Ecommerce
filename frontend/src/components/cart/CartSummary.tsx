/**
 * CartSummary: the basket page's summary panel (Phase 15, taken out of pages/Cart.tsx). Module: components/cart.
 *
 * Shows the subtotal for the whole basket (the server's), each seller's subtotal when there are several, the
 * savings on offer prices, a note on delivery and tax (worked out at each checkout), and, with one seller, that
 * seller's Checkout button. With several sellers the Checkout buttons sit under each seller (CartSellerGroup).
 *
 * Props: groups (CartContext.sellerGroups), count (items in the basket), subtotal, savings, several (more than
 * one part: several sellers, or pre-orders besides goods in stock). Every amount comes from the server; nothing here is charged.
 */
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { groupCheckoutLabel, groupCheckoutPath, groupKey, money, type CartSellerGroupData } from "./cartShared";

interface CartSummaryProps {
  groups: CartSellerGroupData[];
  count: number;
  subtotal: number;
  savings: number;
  several: boolean;
}

/** The summary panel; see the file comment. */
export default function CartSummary({ groups, count, subtotal, savings, several }: CartSummaryProps) {
  const only = groups.length === 1 ? groups[0] : undefined;
  return (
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
          Subtotal ({count} {count === 1 ? "item" : "items"})
        </span>
        <span className="font-semibold">{money(subtotal)}</span>
      </div>
      {several && (
        <ul className="grid gap-2 mb-4 text-ui-caption">
          {groups.map(
            (group) =>
              group.totals && (
                <li
                  key={groupKey(group)}
                  className="flex justify-between gap-3"
                >
                  <span className="text-app-text-light">
                    {group.seller.name}{group.mode === "preorder" && " (pre-order)"}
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
          ? "Check out each part of your basket with its own button. Delivery to your address, tax and stock are checked at each checkout."
          : "Delivery fees and tax will be calculated at checkout."}
      </p>
      {only && (
        <Link
          to={groupCheckoutPath(only)}
          className="flex items-center justify-center gap-3 bg-app-green text-white rounded-xl px-4 py-3.5 mt-6 text-ui-button font-semibold hover:bg-app-green-light"
        >
          {groupCheckoutLabel(only)}{" "}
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
  );
}
