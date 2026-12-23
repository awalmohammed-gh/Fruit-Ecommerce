/**
 * BoostPackageCard: one boost package as a price card: its name, the fixed price, how long it runs, what it covers, its
 * benefits and Select Plan, with a Recommended badge and a short description when the Super Admin gave them.
 * Module: components/admin (shared by the workspaces). Used by pages/seller/SellerBoosts.tsx, and as a preview by
 * pages/admin/BoostPackageDialog.tsx.
 *
 * Props: pack (from the server; the price is never worked out here), covers and benefits (utils/boostPackages.ts),
 * blocked (it can't be bought now; the page says why), onSelect. PackageGrid lays the cards out: as many beside each
 * other as fit, all the same height. No requests.
 */
import type { ReactNode } from "react";
import { CheckIcon } from "lucide-react";
import type { BoostPackage } from "../../frontApisRoute/boosts";
import { money, plural } from "../../pages/admin/lib/format";
import ui from "./ui.module.css";
import styles from "./BoostPackageCard.module.css";

interface BoostPackageCardProps { pack: BoostPackage; covers: string; benefits: string[]; blocked: boolean; onSelect: () => void }

export default function BoostPackageCard({ pack, covers, benefits, blocked, onSelect }: BoostPackageCardProps) {
  return (
    <li className={styles.card} data-blocked={blocked || undefined} data-recommended={pack.recommended || undefined}>
      <div className={styles.top}>
        <h3 className={styles.name}>{pack.name}</h3>
        {pack.recommended && <span className={styles.badge}>Recommended</span>}
      </div>
      {pack.description && <p className={styles.description}>{pack.description}</p>}
      <p className={styles.price}>{money(pack.price)}</p>
      <p className={styles.once}>One-time payment</p>
      <dl className={styles.facts}>
        <div><dt>Runs for</dt><dd>{plural(pack.days, "day")}</dd></div>
        <div><dt>Covers</dt><dd>{covers}</dd></div>
      </dl>
      <ul className={styles.benefits}>
        {benefits.map((benefit) => <li key={benefit}><CheckIcon aria-hidden="true" /> <span>{benefit}</span></li>)}
      </ul>
      <button type="button" className={`${ui.button} ${ui.primary} ${styles.select}`} disabled={blocked} onClick={onSelect}
        aria-label={`${blocked ? "Not available now" : "Select Plan"}: ${pack.name}, ${money(pack.price)} for ${plural(pack.days, "day")}`}>
        {blocked ? "Not available now" : "Select Plan"}
      </button>
    </li>
  );
}

export function PackageGrid({ label, children }: { label: string; children: ReactNode }) {
  return <ul className={styles.grid} aria-label={label}>{children}</ul>;
}
