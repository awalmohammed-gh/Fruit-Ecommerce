/**
 * PreorderDetails: everything about one listing on pre-order, in a window. Module: pages/admin/preorders.
 * Parent: AdminPreorders.tsx. Props: option, onClose, and onArrival and onDate, given only when this person may record
 * goods or change the date (GreenFarm's own products).
 * Customers are not named here: the server never sends them with this list.
 */
import type { ReactNode } from "react";
import { CalendarClockIcon, PackageCheckIcon } from "lucide-react";
import Modal from "../../../components/admin/Modal";
import Thumb from "../../../components/admin/Thumb";
import type { PlatformPreorderOption } from "../../../frontApisRoute/preorders";
import { money, number } from "../lib/format";
import { day, dayRange, listingId } from "../lib/preorderPage";
import { Reservations, SellerCell, StatusPill } from "./PreordersTable";
import ui from "../../../components/admin/ui.module.css";
import styles from "./preorders.module.css";

interface Props { option: PlatformPreorderOption; onClose: () => void; onArrival?: (() => void) | undefined; onDate?: (() => void) | undefined }

export default function PreorderDetails({ option, onClose, onArrival, onDate }: Props) {
  const facts: [string, ReactNode][] = [
    ["Expected arrival", dayRange(option.expectedFrom, option.expectedTo)],
    ...(option.opensAt ? [["Ordering opens", day(option.opensAt)] as [string, ReactNode]] : []),
    ["Order deadline", day(option.closesAt)],
    ["Pre-order price", money(option.price)],
    ["Most per customer", number(option.perCustomer)],
    ["Places left", number(option.placesLeft)],
    ["Still to come", number(option.waiting)],
    ["Here, not given to an order yet", number(option.held)],
    ["Given to orders", number(option.allocated)],
    ["Worth of what is still to come", money(option.value)],
    ["Listing ID", listingId(option)],
  ];
  return (
    <Modal open wide onClose={onClose} title={option.name} description={option.label} footer={<>
      <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose}>Close</button>
      {onDate && <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onDate}><CalendarClockIcon aria-hidden="true" /> Change date</button>}
      {onArrival && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={onArrival}><PackageCheckIcon aria-hidden="true" /> Goods arrived</button>}
    </>}>
      <div className={styles.summary}>
        <Thumb src={option.image} size={88} />
        <div><SellerCell seller={option.seller} /><StatusPill option={option} /></div>
        <div><span>Reservations</span><Reservations option={option} /></div>
      </div>
      <dl className={styles.facts}>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {option.note && <p className={styles.note}><b>Note for customers</b>{option.note}</p>}
      {option.seller && !option.seller.own && <p className={styles.hint}>{option.seller.name} records its own arrivals and changes its own dates.</p>}
    </Modal>
  );
}
