/**
 * CartLine: one product, in the selling option chosen, in the basket (Phase 15, taken out of pages/Cart.tsx). Module: components/cart; used by
 * CartSellerGroup.
 *
 * Shows the picture, name, unit price, the Organic tag, an out-of-stock notice, Remove, the quantity stepper and the
 * line total (the server's, with the struck-through original price when the product is on offer).
 *
 * A pre-ordered line says when its goods are expected, or that it can't be pre-ordered any more.
 *
 * Props: item (the line), saving (the cart is saving: every button waits), onQuantity(line, quantity) and
 * onRemove(line), both from CartContext. The + button stops at the server's maximum for the line
 * (utils/orderLimits.ts); the server checks the quantity again on every change.
 */
import { Link } from "react-router-dom";
import { Leaf, Minus, Plus, Trash2 } from "lucide-react";
import { productPath, sizedImage } from "../../utils/links";
import { maxQuantity } from "../../utils/orderLimits";
import { shortExpected } from "../../utils/preorders";
import type { LineRef } from "../../utils/sellingOptions";
import { money, type CartLineData } from "./cartShared";

interface CartLineProps {
  item: CartLineData;
  saving: boolean;
  onQuantity: (line: LineRef, quantity: number) => void;
  onRemove: (line: LineRef) => void;
}

/** One basket line; see the file comment. */
export default function CartLine({ item, saving, onQuantity, onRemove }: CartLineProps) {
  const { product, quantity } = item;
  // Names the option too, so two sizes of one product have different button names for screen readers.
  const name = `${product.name}, ${product.unit}`;
  const path = item.variant ? `${productPath(product)}?option=${encodeURIComponent(item.variant)}` : productPath(product);
  return (
    <li className="basket-item-row">
      <div className="flex gap-4 items-center min-w-0">
        <Link
          to={path}
          aria-label={`View ${name}`}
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
            to={path}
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
          {item.mode === "preorder" && product.preorder && item.maxQuantity !== 0 && (
            <p className="text-ui-caption text-app-green font-semibold mt-1.5">
              Pre-order, expected {shortExpected(product.preorder)}
            </p>
          )}
          {item.maxQuantity === 0 && (
            <p className="text-ui-caption text-red-700 mt-2">
              {item.mode === "preorder" ? "Can't be pre-ordered any more. Remove it to check out." : "Out of stock. Remove it to check out."}
            </p>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => onRemove(item)}
            aria-label={`Remove ${name} from cart`}
            className="flex items-center gap-1.5 text-ui-button text-app-text-light hover:text-red-700 mt-2"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            Remove
          </button>
        </div>
      </div>
      <div className="basket-item-actions">
        <div
          role="group"
          aria-label={`Quantity of ${name}`}
          className="inline-flex w-fit items-center rounded-xl border border-app-border bg-app-cream/40"
        >
          <button
            type="button"
            disabled={saving}
            aria-label={
              quantity === 1
                ? `Remove ${name}`
                : `Decrease ${name} quantity`
            }
            onClick={() => onQuantity(item, quantity - 1)}
            className="size-11 flex-center rounded-l-xl hover:bg-green-50"
          >
            <Minus className="size-3.5" aria-hidden="true" />
          </button>
          <output
            className="min-w-7 text-center text-ui-body font-semibold"
            aria-live="polite"
          >
            {quantity}
          </output>
          <button
            type="button"
            aria-label={`Increase ${name} quantity`}
            disabled={saving || quantity >= maxQuantity(product, item)}
            onClick={() => onQuantity(item, quantity + 1)}
            className="size-11 flex-center rounded-r-xl hover:bg-green-50 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="text-right">
          <p className="text-ui-body font-semibold">
            {money(item.lineTotal ?? product.price * quantity)}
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
}
