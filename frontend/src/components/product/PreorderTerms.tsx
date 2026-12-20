/**
 * PreorderTerms: what a shopper should know before pre-ordering the option chosen on the product page.
 * Module: components/product; used by pages/ProductPage.tsx in place of the stock line. Reusable.
 *
 * Props: preorder (the option's, from the server) and seller (its name). State: none.
 * Shows when the goods are expected (always an estimate), the seller's note, until when it can be pre-ordered, how many
 * places are left when there are few, and how paying and cancelling work. When it isn't open it says so instead.
 */
import { CalendarClock } from "lucide-react";
import type { PreorderInfo } from "../../types";
import { expectedText, longDay, preorderClosedText } from "../../utils/preorders";

export default function PreorderTerms({ preorder, seller }: { preorder: PreorderInfo; seller: string }) {
  const closed = preorderClosedText(preorder);
  return (
    <div className="pd-preorder">
      <p className="pd-preorder-date"><CalendarClock aria-hidden="true" /><span>{closed ? `${closed}. ` : "Pre-order. "}Expected {expectedText(preorder)}</span></p>
      {preorder.note && <p className="pd-preorder-note">{preorder.note}</p>}
      {(!closed || preorder.state === "upcoming") && (
        <ul>
          {preorder.state === "upcoming" && preorder.opensAt && <li>Opens on {longDay(preorder.opensAt)}.</li>}
          <li>You can pre-order until {longDay(preorder.closesAt)}{preorder.placesLeft !== undefined && !closed ? `. Only ${preorder.placesLeft} left` : ""}.</li>
          <li>The date is {seller}'s estimate. We'll tell you if it changes.</li>
          <li>Nothing to pay now: you pay in cash when your order arrives, at the price shown today.</li>
          <li>You can cancel free of charge until your order is packed.</li>
        </ul>
      )}
    </div>
  );
}
