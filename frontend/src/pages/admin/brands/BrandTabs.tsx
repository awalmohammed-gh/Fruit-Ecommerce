/**
 * BrandTabs: the parts of the admin Brand Advertising page, each with an icon and how many there are.
 * Module: pages/admin/brands. Parent: AdminBrands.tsx, which keeps the chosen one in the address.
 * Props: value, tabs (`waiting`: the count is work for you, shown in amber), onChange.
 */
import type { LucideIcon } from "lucide-react";
import { number } from "../lib/format";
import styles from "./brandPage.module.css";

interface BrandTab<T extends string> { value: T; label: string; icon: LucideIcon; count?: number; waiting?: boolean }

export default function BrandTabs<T extends string>({ value, tabs, onChange }: { value: T; tabs: BrandTab<T>[]; onChange: (value: T) => void }) {
  return (
    <div className={styles.tabs} role="tablist" aria-label="Brand advertising">
      {tabs.map(({ value: tab, label, icon: Icon, count, waiting }) => (
        <button key={tab} type="button" role="tab" aria-selected={tab === value} className={styles.tab} onClick={() => onChange(tab)}>
          <Icon aria-hidden="true" /> {label}
          {count !== undefined && <span className={styles.tabCount} data-waiting={waiting || undefined}>{number(count)}{waiting && <span className="sr-only"> new</span>}</span>}
        </button>
      ))}
    </div>
  );
}
