/** CardHead: a card's icon, title and one line of explanation, with its controls on the right. Module: admin, revenue. */
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import styles from "./revenue.module.css";

export default function CardHead({ icon: Icon, id, title, text, children }: { icon: LucideIcon; id: string; title: string; text: ReactNode; children?: ReactNode }) {
  return (
    <div className={styles.cardHead}>
      <Icon aria-hidden="true" />
      <div><h2 id={id}>{title}</h2><p>{text}</p></div>
      {children && <div className={styles.cardActions}>{children}</div>}
    </div>
  );
}
