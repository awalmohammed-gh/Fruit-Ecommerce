import { Coins } from "lucide-react";
import { usePartner } from "./DeliveryLayout";
import { deliveryApi } from "../../frontApisRoute/delivery";
import { useResource } from "../../hooks/useResource";
import { ErrorCard, LoadingCards } from "../../components/Delivery/States";
import { cedis } from "../../utils/delivery";
import { useVisiblePolling } from "../../hooks/useVisiblePolling";

export default function DeliveryEarnings() {
  const { partner } = usePartner();
  const result = useResource(`driver-earnings:${partner._id}`, deliveryApi.summary, partner._id);
  useVisiblePolling(result.reload, 30_000, true);
  if (!result.data && !result.error) return <LoadingCards count={1} />;
  const earnings = result.data?.summary.earnings;
  if (!earnings) return <ErrorCard message={result.error ?? "Earnings are unavailable."} onRetry={result.reload} />;
  return <section className="max-w-2xl rounded-2xl border border-app-border bg-white p-6">
    <Coins className="text-app-green" /><h2 className="mt-3 font-semibold">Today’s earnings</h2>
    <p className="text-3xl font-bold text-app-green">{cedis(earnings.total)}</p>
    {earnings.orders.length ? <ul className="mt-5 divide-y divide-app-border">{earnings.orders.map(order =>
      <li key={order.number} className="flex justify-between py-3"><span>Order #{order.number}</span><strong>{cedis(order.amount)}</strong></li>)}</ul>
      : <p className="mt-4">No completed deliveries today.</p>}
  </section>;
}
