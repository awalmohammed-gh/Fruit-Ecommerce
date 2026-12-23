/**
 * BrandHero: the welcome card at the top of the admin Brand Advertising page: its title, what it is for, what brands get
 * and a small drawing of an advert. Module: pages/admin/brands. Parent: AdminBrands.tsx. No props, state or requests.
 */
import { CalendarDaysIcon, ChartNoAxesColumnIcon, TargetIcon, ZapIcon, type LucideIcon } from "lucide-react";
import produce from "../../../assets/optimized/brand-advert-card-320.webp";
import styles from "./brandPage.module.css";

const BENEFITS: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: TargetIcon, title: "Reach more shoppers", text: "Brands show a picture on the home and category pages" },
  { icon: ChartNoAxesColumnIcon, title: "Track performance", text: "See how often each advert is seen and clicked" },
  { icon: CalendarDaysIcon, title: "Flexible packages", text: "A fixed price for a fixed number of days" },
];

export default function BrandHero() {
  return (
    <header className={styles.hero}>
      <div className={styles.heroText}>
        <h1>Brand Advertising on GreenFarm</h1>
        <p>Manage requests, campaigns, packages and results for outside businesses that advertise here.</p>
      </div>
      <ul className={styles.benefits}>
        {BENEFITS.map(({ icon: Icon, title, text }) => <li key={title}><Icon aria-hidden="true" /><div><strong>{title}</strong><span>{text}</span></div></li>)}
      </ul>
      <div className={styles.art} aria-hidden="true">
        <div className={styles.artCard}><span className={styles.artTag}><ZapIcon /> Sponsored</span><img src={produce} alt="" /><i /><i /></div>
      </div>
    </header>
  );
}
