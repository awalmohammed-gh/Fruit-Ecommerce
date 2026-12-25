/**
 * FigureCard: one headline figure, with its change against the period before and a small line of how it went.
 * Module: admin, revenue. Props: icon, tone, label, info (behind the (i) button), value, change (null: nothing before to
 * compare with; undefined: not compared), versus ("vs previous 30 days"), note (instead of a change), line (left out: none).
 */
import type { ReactNode } from "react";
import { ArrowDownIcon, ArrowUpIcon, type LucideIcon } from "lucide-react";
import InfoHeading from "../finance/overview/InfoHeading";
import { trendPaths } from "../lib/dashboard";
import type { Change } from "../lib/revenuePage";
import styles from "./revenue.module.css";

interface FigureCardProps { icon: LucideIcon; tone: "green" | "purple" | "amber" | "red"; label: string; info: string; value: ReactNode; change?: Change | null; versus?: string; note?: ReactNode; line?: number[] }

export default function FigureCard({ icon: Icon, tone, label, info, value, change, versus, note, line }: FigureCardProps) {
  const paths = line && line.length > 1 ? trendPaths(line) : null;
  return (
    <article className={styles.figure} data-tone={tone}>
      <span className={styles.figureIcon} aria-hidden="true"><Icon /></span>
      <div className={styles.figureText}>
        <InfoHeading title={label} info={info} level={3} />
        <strong>{value}</strong>
        <p data-line={paths ? "" : undefined}>
          {change && <b data-way={change.way}>{change.way === "up" ? <ArrowUpIcon aria-hidden="true" /> : change.way === "down" ? <ArrowDownIcon aria-hidden="true" /> : null}{change.text}</b>}
          {change === null ? "Nothing before to compare" : versus && change ? <span>{versus}</span> : note}
        </p>
      </div>
      {paths && <svg className={styles.spark} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d={paths.area} /><path d={paths.line} /></svg>}
    </article>
  );
}
