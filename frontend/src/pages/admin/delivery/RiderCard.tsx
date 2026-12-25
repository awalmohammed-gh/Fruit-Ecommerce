/**
 * RiderCard: one delivery partner on the Delivery Partners page: who and where they are, what they do now, how much they
 * delivered and how often it worked. Module: pages/admin/delivery.
 * Props: rider, canChange (may suspend and reactivate), canMoney (sees amounts), onView, onChange (suspend or reactivate).
 * How much cash a rider holds is for the people who look after the money; the others see only that it must be handed in.
 */
import { Link, useNavigate } from "react-router-dom";
import { ArrowRightIcon, BanIcon, ClipboardListIcon, EyeIcon, MapPinIcon, PhoneIcon, RotateCcwIcon, WalletIcon } from "lucide-react";
import ActionMenu, { type MenuAction } from "../../../components/admin/ActionMenu";
import type { PartnerRow } from "../../../frontApisRoute/delivery";
import { timeAgo } from "../../../utils/actionCenter";
import { TRANSPORT_LABEL } from "../../../utils/delivery";
import { canTakeOrders, initials, RIDER_STATE, riderState, successRate } from "../lib/deliveryPage";
import { date, money, number } from "../lib/format";
import { TRANSPORT_ICON } from "./transport";
import list from "../orders/orders.module.css";
import styles from "./people.module.css";

interface Props { rider: PartnerRow; canChange: boolean; canMoney: boolean; onView: () => void; onChange: () => void }

export default function RiderCard({ rider, canChange, canMoney, onView, onChange }: Props) {
  const navigate = useNavigate();
  const state = riderState(rider), rate = successRate(rider), Transport = TRANSPORT_ICON[rider.transportType];
  const actions: MenuAction[] = [
    { label: "View their file", icon: EyeIcon, onSelect: onView },
    ...(canTakeOrders(rider) ? [{ label: `Orders waiting in ${rider.region}`, icon: ClipboardListIcon, onSelect: () => navigate(`/admin/delivery/assignments?status=waiting&area=${encodeURIComponent(rider.region)}`) }] : []),
    ...(canChange ? [state === "suspended" ? { label: "Reactivate partner", icon: RotateCcwIcon, separated: true, onSelect: onChange } : { label: "Suspend partner", icon: BanIcon, danger: true, separated: true, onSelect: onChange }] : []),
  ];
  return (
    <li className={styles.riderCard} data-state={state}>
      <div className={styles.riderTop}>
        <span className={styles.bigFace} aria-hidden="true">{initials(rider.fullName)}<i /></span>
        <div><button type="button" onClick={onView}>{rider.fullName}</button><span className={styles.state}>{RIDER_STATE[state]}</span></div>
        <ActionMenu className={list.square} label={`Actions for ${rider.fullName}`} actions={actions} />
      </div>
      <p className={styles.riderPlace}><span><MapPinIcon aria-hidden="true" />{rider.city}, {rider.region}</span><span title={rider.vehicleType || undefined}><Transport aria-hidden="true" />{TRANSPORT_LABEL[rider.transportType]}</span></p>
      <dl className={styles.riderFigures}>
        <div><dt>With them</dt><dd>{number(rider.activeDeliveries)}</dd></div>
        <div><dt>Delivered</dt><dd>{number(rider.completedDeliveries)}</dd></div>
        <div><dt title="Of the deliveries that ended, how many reached the customer">Success</dt><dd>{rate === null ? "–" : `${rate}%`}</dd></div>
      </dl>
      <span className={styles.rate} aria-hidden="true"><i style={{ width: `${rate ?? 0}%` }} data-low={(rate !== null && rate < 80) || undefined} /></span>
      <p className={styles.riderLast}>{rider.lastDeliveredAt ? `Last delivery ${timeAgo(rider.lastDeliveredAt)}` : state === "invited" ? "Waiting for them to activate their account" : "No delivery yet"}
        {rider.approvedAt && <span>Since {date(rider.approvedAt)}</span>}</p>
      {canMoney && !!rider.cashHeld && <Link className={styles.cash} data-limit={rider.atCashLimit || undefined} to="/admin/delivery/cash"><WalletIcon aria-hidden="true" />Holds {money(rider.cashHeld)}{rider.atCashLimit && ", must hand it in"}</Link>}
      {!canMoney && rider.atCashLimit && <p className={styles.cash} data-limit=""><WalletIcon aria-hidden="true" />Must hand in cash before new orders</p>}
      <div className={styles.riderLinks}>
        <a href={`tel:${rider.phone.replace(/[^\d+]/g, "")}`}><PhoneIcon aria-hidden="true" />{rider.phone}</a>
        <Link to={`/admin/delivery/assignments?status=all&q=${encodeURIComponent(rider.fullName)}`} aria-label={`Deliveries of ${rider.fullName}`}>Deliveries <ArrowRightIcon aria-hidden="true" /></Link>
      </div>
    </li>
  );
}
