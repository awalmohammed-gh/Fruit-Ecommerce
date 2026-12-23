/**
 * BrandStats: the four figures of the admin Brand Advertising page: money received, adverts running, what waits for
 * GreenFarm's answer and adverts that end soon. Module: pages/admin/brands. Parent: AdminBrands.tsx.
 * Props: stats (lib/brandStats.ts), showRevenue: the Super Admin only, as other staff see no totals of the shop's money
 * here. No state, no requests.
 */
import type { ReactNode } from "react";
import { CirclePlayIcon, ClipboardCheckIcon, ClockIcon, CoinsIcon, type LucideIcon } from "lucide-react";
import { RevenueNote } from "../boosts/BoostStats";
import { EXPIRING_DAYS, REVENUE_DAYS, type BrandStats as Stats } from "../lib/brandStats";
import { money, number, plural } from "../lib/format";
import styles from "./brandPage.module.css";

type StatTone = "money" | "running" | "pending" | "ending";

function Stat({ tone, title, icon: Icon, value, note, children }: { tone: StatTone; title: string; icon: LucideIcon; value: string; note: ReactNode; children?: ReactNode }) {
  return (
    <article className={styles.stat} data-tone={tone}>
      <span className={styles.statIcon} aria-hidden="true"><Icon /></span>
      <div className={styles.statBody}><h2>{title}</h2><p className={styles.statValue}>{value}</p><p className={styles.statNote}>{note}</p></div>
      {children}
    </article>
  );
}

/** The money adding up over the days. Only a picture: the amount beside it says the same. */
function GrowthLine({ line }: { line: number[] }) {
  const top = line.at(-1) || 1;
  const points = line.map((total, index) => `${(index / (line.length - 1)) * 100},${38 - (total / top) * 34}`).join(" ");
  return (
    <svg className={styles.growth} viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`0,40 ${points} 100,40`} /><polyline points={points} />
    </svg>
  );
}

export default function BrandStats({ stats, showRevenue }: { stats: Stats; showRevenue: boolean }) {
  const { revenue, running, scheduled, pending, expiring } = stats;
  return (
    <section className={styles.stats} aria-label="Brand advertising figures">
      {showRevenue && <Stat tone="money" title={`Advertising revenue, ${REVENUE_DAYS} days`} icon={CoinsIcon} value={revenue ? money(revenue.now) : "–"} note={<RevenueNote revenue={revenue} />}>
        {!!revenue?.now && <GrowthLine line={revenue.line} />}
      </Stat>}
      <Stat tone="running" title="Running campaigns" icon={CirclePlayIcon} value={number(running)} note={`${number(scheduled)} more scheduled`} />
      <Stat tone="pending" title="Pending approval" icon={ClipboardCheckIcon} value={number(pending.requests + pending.campaigns)} note={`${plural(pending.requests, "request")}, ${plural(pending.campaigns, "campaign")}`} />
      <Stat tone="ending" title="Ending soon" icon={ClockIcon} value={number(expiring)} note={`In the next ${EXPIRING_DAYS} days`} />
    </section>
  );
}
