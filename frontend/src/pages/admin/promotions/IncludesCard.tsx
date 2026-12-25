/** IncludesCard: "What a promotion can include", beside the list. Module: pages/admin/promotions. No state, no requests. */
import { CheckIcon } from "lucide-react";
import styles from "./promotions.module.css";

const PARTS = [
  { title: "Banner image and landing page", text: "A dedicated promotional banner and a curated landing page for the campaign." },
  { title: "Eligible discounted products only", text: "Showcases products that already have active discounts set by sellers." },
  { title: "Scheduling and visibility control", text: "Choose when the campaign goes live, when it ends, and where it appears (home page, deals page)." },
  { title: "Participating sellers and product counts", text: "Include products from one or multiple sellers and see the total number of participating sellers and products." },
];

export default function IncludesCard() {
  return (
    <section className={styles.card} aria-labelledby="promotion-includes">
      <header className={styles.cardHead}><h2 id="promotion-includes">What a promotion can include</h2></header>
      <ul className={styles.includes}>
        {PARTS.map(({ title, text }) => <li key={title}><span aria-hidden="true"><CheckIcon /></span><b>{title}</b><p>{text}</p></li>)}
      </ul>
    </section>
  );
}
