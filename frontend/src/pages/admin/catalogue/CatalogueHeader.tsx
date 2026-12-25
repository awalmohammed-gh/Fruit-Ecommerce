/**
 * CatalogueHeader: the top of every Catalogue page: an icon tile, the title with a count beside it, one line of help and
 * the page's buttons. Module: pages/admin/catalogue. Props: icon, title, count, text, children (the buttons).
 */
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import styles from "./catalogue.module.css";

export default function CatalogueHeader({ icon: Icon, title, count, text, children }: { icon: LucideIcon; title: string; count?: string | undefined; text: string; children?: ReactNode }) {
  return (
    <header className={styles.header}>
      <span className={styles.headerIcon} aria-hidden="true"><Icon /></span>
      <div className={styles.headerText}>
        <h1>{title}{count && <span>{count}</span>}</h1>
        <p>{text}</p>
      </div>
      {children && <div className={styles.headerActions}>{children}</div>}
    </header>
  );
}
