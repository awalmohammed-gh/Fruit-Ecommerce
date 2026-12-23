/**
 * SectionCard: one section of the admin Boosts page: an icon, a title with what it is for, a button on the right, and
 * its content. Module: pages/admin (Marketing). No state, no requests.
 */
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import styles from "./boosts.module.css";

interface SectionCardProps { title: string; description: string; icon: LucideIcon; action?: ReactNode; children: ReactNode }

export default function SectionCard({ title, description, icon: Icon, action, children }: SectionCardProps) {
  return (
    <section className={styles.card}>
      <header className={styles.cardHead}>
        <span className={styles.tile} aria-hidden="true"><Icon /></span>
        <div className={styles.cardTitle}><h2>{title}</h2><p>{description}</p></div>
        {action}
      </header>
      {children}
    </section>
  );
}
