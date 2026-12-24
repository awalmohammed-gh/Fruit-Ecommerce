/**
 * KeepLocationOn: live location for the driver pages that don't load the rider's deliveries themselves (history, earnings,
 * profile, one delivery), so opening or refreshing any of them keeps the customer's map moving. Module: pages/delivery;
 * drawn by DeliveryLayout. Props: ownerId (the signed-in rider). Shows nothing. API: deliveryApi.active.
 */
import { useLocationShare } from "../../components/Delivery/useLocationShare";
import { deliveryApi } from "../../frontApisRoute/delivery";
import { riderLive, useLiveChanges } from "../../hooks/useLiveChanges";
import { useResource } from "../../hooks/useResource";

export default function KeepLocationOn({ ownerId }: { ownerId: string }) {
  const { data, reload } = useResource(`partner-carrying:${ownerId}`, deliveryApi.active, ownerId);
  useLiveChanges(riderLive(ownerId), "deliveries", reload);
  useLocationShare(data?.deliveries ?? [], data !== null);
  return null;
}
