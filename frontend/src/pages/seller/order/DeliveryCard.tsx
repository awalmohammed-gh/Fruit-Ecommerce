/**
 * "Delivery details": the rider and when they collected and delivered the order. Module: pages/seller/order.
 * Parent: SellerOrderDetail. Props: order.
 * Privacy: the server sends the rider's first name only, and the phone number only while the rider has the order and
 * this member may change orders; without a number there is no call button.
 */
import type { ReactNode } from "react";
import { BikeIcon, CalendarCheckIcon, CarIcon, FlagIcon, PhoneIcon, TruckIcon, UserRoundIcon, type LucideIcon } from "lucide-react";
import Panel from "../../../components/admin/Panel";
import ui from "../../../components/admin/ui.module.css";
import type { SellerOrderDetail } from "../../../frontApisRoute/vendors";
import { date } from "../../admin/lib/format";
import { reachedAt } from "../lib/orderPage";
import styles from "./order.module.css";

const VEHICLE: Record<string, { icon: LucideIcon; label: string }> = {
  motorbike: { icon: BikeIcon, label: "Motorbike" }, bicycle: { icon: BikeIcon, label: "Bicycle" }, car: { icon: CarIcon, label: "Car" }, van: { icon: TruckIcon, label: "Van" },
};

export default function DeliveryCard({ order }: { order: SellerOrderDetail }) {
  const { rider, fulfilment, status, timeline } = order;
  const own = fulfilment === "pickup";
  const vehicle = VEHICLE[rider?.transport ?? ""];
  const Icon = own ? UserRoundIcon : vehicle?.icon ?? TruckIcon;
  const name = own ? "Customer's own rider" : rider?.firstName || (rider ? "GreenFarm rider" : status === "Delivered" ? "GreenFarm" : "Not chosen yet");
  const delivered = rider?.deliveredAt ?? (status === "Delivered" ? reachedAt(timeline, "Delivered") : null);
  const moment = (icon: ReactNode, label: string, at: string | null | undefined) => <div className={styles.moment}>{icon}<p><strong>{label}</strong><span>{at ? date(at, true) : "Not yet"}</span></p></div>;
  return (
    <Panel icon={TruckIcon} className={`${styles.card} ${styles.deliveryCard}`} title="Delivery details">
      <div className={styles.delivery}>
        <div className={styles.rider}>
          <span className={styles.riderIcon} aria-hidden="true"><Icon /></span>
          <p><small>{own ? "Collected by" : "Assigned rider"}</small><strong>{name}</strong>{vehicle && !own && <small>{vehicle.label}</small>}</p>
          {rider?.phone && <a href={`tel:${rider.phone.replace(/[^\d+]/g, "")}`} className={`${ui.button} ${ui.primary}`} aria-label={`Call ${name}, ${rider.phone}`}><PhoneIcon aria-hidden="true" /> Call</a>}
        </div>
        {!own && moment(<CalendarCheckIcon aria-hidden="true" />, "Picked up", rider?.pickedUpAt)}
        {moment(<FlagIcon aria-hidden="true" />, own ? "Collected" : "Delivered", delivered)}
      </div>
    </Panel>
  );
}
