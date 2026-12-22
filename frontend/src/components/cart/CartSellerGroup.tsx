/**
 * CartSellerGroup: one seller's part of the basket (multi-vendor cart grouping, Phase 15, taken out of
 * pages/Cart.tsx). Module: components/cart; used by the basket page.
 *
 * Lists the seller's lines (CartLine). With headings on, it is titled "From <seller>" with a link to the seller's
 * store. With several sellers in the basket, its footer shows the seller's subtotal (the server's) and that seller's
 * subtotal. Since 2026-12-22 the whole basket is checked out once (the summary's button), and each seller still
 * receives its own order, so the group has no checkout button of its own.
 * A seller's pre-orders are a group of their own, marked "Pre-order" with a "Pre-order from <seller>" button.
 *
 * Props: group (from CartContext.sellerGroups), headings (show the seller heading), several (more than one seller),
 * onQuantity and onRemove (passed on to each line).
 */
import { Link } from "react-router-dom";
import { Store } from "lucide-react";
import { vendorPath } from "../../utils/links";
import { lineKey, type LineRef } from "../../utils/sellingOptions";
import CartLine from "./CartLine";
import { money, type CartSellerGroupData } from "./cartShared";

interface CartSellerGroupProps {
  group: CartSellerGroupData;
  headings: boolean;
  several: boolean;
  onQuantity: (line: LineRef, quantity: number) => void;
  onRemove: (line: LineRef) => void;
}

/** One seller's lines, subtotal and checkout button; see the file comment. */
export default function CartSellerGroup({ group, headings, several, onQuantity, onRemove }: CartSellerGroupProps) {
  const preorder = group.mode === "preorder";
  return (
    <section
      aria-label={headings || preorder ? `${preorder ? "Pre-order from" : "From"} ${group.seller.name}` : undefined}
      className="basket-seller"
    >
      {(headings || preorder) && (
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
            {preorder && <span className="basket-preorder">Pre-order</span>}
          </h2>
        </div>
      )}
      <ul className="rounded-2xl border border-app-border bg-white divide-y divide-app-border">
        {group.items.map((item) => (
          <CartLine key={lineKey(item)} item={item} onQuantity={onQuantity} onRemove={onRemove} />
        ))}
      </ul>
      {several && (
        <div className="basket-seller-footer">
          {group.totals && (
            <dl className="basket-seller-totals">
              <div>
                <dt>{preorder ? "Pre-order subtotal" : `${group.seller.name} subtotal`}</dt>
                <dd>{money(group.totals.subtotal)}</dd>
              </div>
            </dl>
          )}
        </div>
      )}
    </section>
  );
}
