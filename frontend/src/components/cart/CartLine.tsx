/**
 * CartLine: one product, in the selling option chosen, in the basket. Module: components/cart; used by pages/Cart.tsx.
 *
 * Shows the picture, name, unit price, whether it is in stock (or when a pre-order is expected), the line total with the
 * price before the discount, Remove, and the quantity buttons. It doesn't say who sells it: the basket is one list, and
 * the server keeps each product's seller for checkout.
 *
 * Props: item (the line), lowStockAt (from what number "Only 3 left" shows), onQuantity(line, quantity) and
 * onRemove(line), both from CartContext. The buttons answer at once, also while an earlier change is still being saved
 * (CartContext shows the change and saves it behind). − stops at 1 (Remove takes the line out) and + at the server's
 * maximum for the line (utils/orderLimits.ts); the server checks the quantity again on every change.
 */
import { Link } from "react-router-dom";
import { CircleAlert, Leaf, Minus, Plus, Trash2 } from "lucide-react";
import type { CartItem } from "../../types";
import { productPath, sizedImage } from "../../utils/links";
import { maxQuantity } from "../../utils/orderLimits";
import type { LineRef } from "../../utils/sellingOptions";
import { lineStatus, money } from "./cartShared";

interface CartLineProps {
  item: CartItem;
  lowStockAt: number;
  onQuantity: (line: LineRef, quantity: number) => void;
  onRemove: (line: LineRef) => void;
}

/** One basket line; see the file comment. */
export default function CartLine({ item, lowStockAt, onQuantity, onRemove }: CartLineProps) {
  const { product, quantity } = item;
  // Names the option too, so two sizes of one product have different button names for screen readers.
  const name = `${product.name}, ${product.unit}`;
  const path = item.variant ? `${productPath(product)}?option=${encodeURIComponent(item.variant)}` : productPath(product);
  const status = lineStatus(item, lowStockAt);
  return (
    <li className="basket-line">
      <Link to={path} aria-label={`View ${name}`} className="basket-line-photo">
        <img src={sizedImage(product.image, 192)} alt="" width={96} height={96} />
      </Link>
      <div className="basket-line-info">
        <h2><Link to={path}>{product.name}</Link></h2>
        <p>{money(product.price)} / {product.unit}</p>
        <p className="basket-line-status" data-state={status.state}>
          {(status.state === "low" || status.state === "out") && <CircleAlert aria-hidden="true" />}
          {status.text}
        </p>
        {product.isOrganic && <p className="basket-line-organic"><Leaf aria-hidden="true" /> Organic</p>}
      </div>
      <div className="basket-line-price">
        <strong>{money(item.lineTotal ?? product.price * quantity)}</strong>
        {product.originalPrice > product.price && (
          <p><s>{money(product.originalPrice * quantity)}</s>{product.discount > 0 && <span>-{product.discount}%</span>}</p>
        )}
      </div>
      <button type="button" className="basket-line-remove" onClick={() => onRemove(item)} aria-label={`Remove ${name} from cart`}>
        <Trash2 aria-hidden="true" /> Remove
      </button>
      <div role="group" aria-label={`Quantity of ${name}`} className="basket-stepper">
        <button type="button" aria-label={`Decrease ${name} quantity`} disabled={quantity <= 1} onClick={() => onQuantity(item, quantity - 1)}><Minus aria-hidden="true" /></button>
        <output aria-live="polite">{quantity}</output>
        <button type="button" aria-label={`Increase ${name} quantity`} disabled={quantity >= maxQuantity(product, item)} onClick={() => onQuantity(item, quantity + 1)}><Plus aria-hidden="true" /></button>
      </div>
    </li>
  );
}
