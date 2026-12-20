/**
 * PreorderStatus: on the order tracking page, what a customer waiting for pre-ordered goods wants to know.
 * Module: components/OrderTracking; used by pages/OrderTracking.tsx while the order is "Pre-ordered".
 *
 * Props: order and its preorder details, both from the server. State: none.
 * Shows when the goods are expected, the date first agreed when it has changed, each change with the seller's reason,
 * which items have already come (an order is sent once all of them have), and what happens next.
 */
import { CalendarClockIcon, CheckIcon } from "lucide-react";
import type { Order, OrderPreorder } from "../../types";
import { expectedText, longDay } from "../../utils/preorders";

const at = (value: string) => new Date(value).toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" });

export function PreorderStatus({ order, preorder }: { order: Order; preorder: OrderPreorder }) {
  const changes = preorder.changes ?? [];
  const arrived = new Set(preorder.lines?.filter((line) => line.readyAt).map((line) => line.variant));
  const agreed = { expectedFrom: preorder.agreedFrom, expectedTo: preorder.agreedTo };
  return (
    <section aria-labelledby="preorder-heading" className="bg-white rounded-2xl p-5 sm:p-6 shadow-sm border border-app-border/50">
      <h2 id="preorder-heading" className="text-ui-section text-gray-800 flex items-center gap-2">
        <CalendarClockIcon className="size-5 shrink-0 text-app-green" aria-hidden="true" /><span>Expected {expectedText(preorder)}</span>
      </h2>
      {changes.length > 0 && <p className="text-ui-body text-app-text-light mt-1">When you ordered, it was expected {expectedText(agreed)}.</p>}
      <p className="text-ui-body text-app-text-light mt-3">
        This is the seller's estimate. We'll tell you when your goods arrive, or if the date changes. Your price stays the same,
        there is nothing to pay until delivery, and you can cancel free of charge until your order is packed.
      </p>
      {changes.length > 0 && (
        <div className="mt-4">
          <h3 className="text-ui-card text-gray-800">Changes to the date</h3>
          <ul className="mt-2 space-y-2 text-ui-body">
            {changes.map((change) => (
              <li key={`${change.at}:${change.name}`} className="rounded-xl bg-app-cream/60 p-3 wrap-anywhere">
                <strong className="font-semibold text-gray-800">{order.items.length > 1 && `${change.name}: `}Expected {expectedText({ expectedFrom: change.from, expectedTo: change.to })}</strong>
                <span className="block text-ui-caption text-app-text-light">{at(change.at)}{change.reason && ` · ${change.reason}`}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {order.items.length > 1 && preorder.lines && (
        <ul className="mt-4 space-y-1.5 text-ui-body">
          {order.items.map((item) => {
            const line = preorder.lines!.find((entry) => entry.variant === item.variant);
            const here = !!item.variant && arrived.has(item.variant);
            return (
              <li key={item.variant ?? item.product} className="flex items-start gap-2">
                <CheckIcon className={`size-4 mt-1 shrink-0 ${here ? "text-green-700" : "text-app-border"}`} aria-hidden="true" />
                <span>{item.name} ({item.unit}): {here ? "arrived, kept for you" : line ? `expected by ${longDay(line.expectedTo ?? line.expectedFrom)}` : "on its way"}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
