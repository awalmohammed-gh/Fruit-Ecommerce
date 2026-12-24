/**
 * PreorderHero: the band at the top of the admin Pre-orders page: its title, a note card and a crate of vegetables.
 * Module: pages/admin/preorders. Parent: AdminPreorders.tsx. Props: none. The card and the crate are decoration.
 */
import { CalendarDaysIcon, PackageIcon } from "lucide-react";
import harvest from "../../../assets/optimized/preorder-harvest.webp";
import styles from "./preorders.module.css";

export default function PreorderHero() {
  return (
    <header className={styles.hero}>
      <span className={styles.heroIcon} aria-hidden="true"><PackageIcon /></span>
      <div className={styles.heroText}>
        <h1>Pre-order Management</h1>
        <p>Monitor advance orders, customer reservations and expected stock arrivals across all vendors.</p>
      </div>
      <div className={styles.heroNote} aria-hidden="true">
        <CalendarDaysIcon />
        <p><b>Pre-order</b>Reserve now,<br />get it when it arrives</p>
      </div>
      <div className={styles.crate} aria-hidden="true">
        <img src={harvest} alt="" width={439} height={300} />
        <span /><span />
      </div>
    </header>
  );
}
