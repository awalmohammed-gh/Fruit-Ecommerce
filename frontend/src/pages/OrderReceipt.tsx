/**
 * The receipt for a paid order (/my-orders/:id/receipt): receipt number, date, how it was paid, items and amounts, with
 * a button to print it or save it as a PDF. Opened from the order page, the payment notice and the receipt email.
 * The server decides when there is one (order.receipt): cash at once, mobile money after GreenFarm has confirmed it;
 * before that the page says so. Module: pages, customer account. Props: none.
 * Hooks: useParams, useResource (GET /api/orders/:id, the customer's own orders only), useStoreContact.
 * Only the receipt is printed (OrderReceipt.module.css).
 */
import { Link, useParams } from "react-router-dom";
import { ArrowLeftIcon, PrinterIcon } from "lucide-react";
import Loading from "../components/card/Loading";
import { ordersApi } from "../frontApisRoute/orders";
import { useResource } from "../hooks/useResource";
import { useStoreContact } from "../hooks/useSiteContent";
import { sellerName } from "../utils/sellerGroups";
import styles from "./OrderReceipt.module.css";

const money = (value: number) => value.toLocaleString("en-GH", { style: "currency", currency: "GHS" });
const paidOn = (date: string) => new Date(date).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default function OrderReceipt() {
  const { id = "" } = useParams();
  const { data, error, reload } = useResource(`order:${id}`, () => ordersApi.get(id), id);
  const { phone, email, address } = useStoreContact();
  const order = data?.order;
  const back = <Link to={`/my-orders/${id}`} className="inline-flex items-center gap-2 min-h-11 text-ui-button text-app-text-light hover:text-app-green"><ArrowLeftIcon className="size-4" aria-hidden="true" />Back to the order</Link>;

  if (!order && !error) return <Loading />;
  if (!order || !order.receipt) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center" role={order ? "status" : "alert"}>
        <h1 className="text-ui-page text-gray-800 mb-2">{order ? "No receipt yet" : "We couldn't load this receipt"}</h1>
        <p className="text-ui-body text-app-text-light mb-6">{!order ? error : order.payment?.state === "checking"
          ? `GreenFarm is checking your mobile money payment of ${money(order.total)}. Your receipt appears here when it is confirmed.` : "You get a receipt after you have paid for this order."}</p>
        {order ? back : <button type="button" onClick={reload} className="px-6 min-h-11 bg-app-green text-white text-ui-button font-medium rounded-xl">Try again</button>}
      </div>
    );
  }

  const { receipt } = order;
  const facts: [string, string][] = [
    ["Order", `#${order.number}`],
    ...(order.paidAt ? [["Date paid", paidOn(order.paidAt)] as [string, string]] : []),
    ["Paid by", receipt.paidBy],
    ...(order.payment?.reference ? [["Transaction ID", order.payment.reference] as [string, string]] : []),
    ["Customer", order.shippingAddress.fullName],
    ["Sold by", sellerName(order)],
  ];
  const amounts: [string, string][] = [["Subtotal", money(order.subtotal)], ["Delivery", order.deliveryFee ? money(order.deliveryFee) : "Free"], ...(order.tax ? [["Tax", money(order.tax)] as [string, string]] : [])];

  return (
    <div className="w-full max-w-2xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        {back}
        <button type="button" onClick={() => window.print()} className="min-h-11 px-5 rounded-xl bg-app-green text-white text-ui-button font-semibold flex items-center gap-2 hover:bg-app-green-light">
          <PrinterIcon className="size-4" aria-hidden="true" />Print or save as PDF
        </button>
      </div>
      <article className={`${styles.paper} bg-white rounded-2xl border border-app-border/60 shadow-sm p-5 sm:p-8`} aria-labelledby="receipt-title">
        <header className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-app-border">
          <div>
            <p className="text-ui-section font-bold text-app-green">GreenFarm</p>
            <p className="text-ui-caption text-app-text-light">{[address, phone, email].filter(Boolean).map((line) => <span key={line} className="block break-words">{line}</span>)}</p>
          </div>
          <div className="sm:text-right">
            <h1 id="receipt-title" className="text-ui-section font-semibold text-gray-800">Receipt</h1>
            <p className="text-ui-body font-semibold text-gray-800 tabular-nums">{receipt.number}</p>
            <span className="inline-block mt-1.5 text-ui-caption font-semibold px-2.5 py-1 rounded-full bg-green-100 text-green-800">Paid</span>
          </div>
        </header>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 py-5 border-b border-app-border">
          {facts.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-ui-caption text-app-text-light">{label}</dt><dd className="text-ui-body font-medium text-gray-800 break-words">{value}</dd></div>)}
        </dl>
        <h2 className="sr-only">Items</h2>
        <ul className="py-3 border-b border-app-border">
          {order.items.map((item, index) => (
            <li key={index} className="flex justify-between gap-4 py-2">
              <div className="min-w-0">
                <p className="text-ui-body font-medium text-gray-800 break-words">{item.name}</p>
                <p className="text-ui-caption text-app-text-light">{item.quantity} × {item.unit} at {money(item.price)}</p>
              </div>
              <span className="text-ui-body text-gray-800 whitespace-nowrap tabular-nums">{money(item.price * item.quantity)}</span>
            </li>
          ))}
        </ul>
        <dl className="pt-4 space-y-1.5 text-ui-body">
          {amounts.map(([label, value]) => <div key={label} className="flex justify-between gap-4"><dt className="text-app-text-light">{label}</dt><dd className="tabular-nums text-gray-700">{value}</dd></div>)}
          <div className="flex justify-between gap-4 pt-3 mt-1 border-t-2 border-app-border text-ui-card font-semibold text-gray-900"><dt>Total paid</dt><dd className="tabular-nums">{money(order.total)}</dd></div>
          {!!order.refunded && <div className="flex justify-between gap-4 pt-1.5"><dt className="text-app-text-light">Given back to you</dt><dd className="tabular-nums text-gray-700">{money(order.refunded)}</dd></div>}
        </dl>
        <p className="mt-6 text-ui-caption text-app-text-light text-center">Thank you for shopping with GreenFarm.</p>
      </article>
    </div>
  );
}
