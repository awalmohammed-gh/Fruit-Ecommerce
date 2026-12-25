/**
 * DeliveryHero: the band at the top of the three admin delivery pages: an icon, the title, one line, and a picture.
 * Module: pages/admin/delivery. Props: icon, title, text, action (a link or button), rider (the photo of a rider; the
 * other pages get a drawn route from the shop to a door). The picture is decoration, so screen readers skip it.
 */
import type { ReactNode } from "react";
import { HouseIcon, StoreIcon, type LucideIcon } from "lucide-react";
import photo from "../../../assets/optimized/delivery-rider.webp";
import styles from "./delivery.module.css";

export default function DeliveryHero({ icon: Icon, title, text, action, rider = false }: { icon: LucideIcon; title: string; text: string; action?: ReactNode; rider?: boolean }) {
  return (
    <header className={styles.hero} data-rider={rider || undefined}>
      {rider && <img className={styles.photo} src={photo} alt="" width={696} height={134} />}
      <span className={styles.heroIcon} aria-hidden="true"><Icon /></span>
      <div className={styles.heroText}><h1>{title}</h1><p>{text}</p></div>
      {!rider && (
        <div className={styles.route} aria-hidden="true">
          <StoreIcon />
          <svg viewBox="0 0 220 60" fill="none"><path d="M4 44C40 44 34 14 72 14s34 34 72 34 34-32 72-32" /></svg>
          <HouseIcon />
        </div>
      )}
      {action && <div className={styles.heroAction}>{action}</div>}
    </header>
  );
}
