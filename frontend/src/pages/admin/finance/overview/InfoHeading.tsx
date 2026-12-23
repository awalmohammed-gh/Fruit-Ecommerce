/**
 * InfoHeading: a heading with an (i) button that explains it in one or two sentences. Module: admin, Money overview.
 * The explanation shows on hover (CSS) and stays open after a click or tap; Escape or leaving the button closes it.
 * Props: title, info, level (2 for a section, 3 for a small card). State: whether it was opened by a click.
 */
import { useId, useState } from "react";
import { InfoIcon } from "lucide-react";
import styles from "./moneyOverview.module.css";

interface InfoHeadingProps { title: string; info: string; level?: 2 | 3 }

export default function InfoHeading({ title, info, level = 2 }: InfoHeadingProps) {
  const [open, setOpen] = useState(false);
  const infoId = useId();
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <div className={level === 2 ? styles.heading : styles.headingSmall}>
      <Heading>{title}</Heading>
      <button type="button" className={styles.infoButton} aria-label={`About: ${title}`} aria-expanded={open} aria-controls={infoId}
        onClick={() => setOpen(!open)} onBlur={() => setOpen(false)} onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}>
        <InfoIcon aria-hidden="true" />
      </button>
      <p id={infoId} className={`${styles.infoText} ${open ? styles.infoOpen : ""}`}>{info}</p>
    </div>
  );
}
