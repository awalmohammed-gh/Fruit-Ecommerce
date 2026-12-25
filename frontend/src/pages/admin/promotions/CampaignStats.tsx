/**
 * CampaignStats: how many campaigns are active, scheduled, drafts and ended. Module: pages/admin/promotions.
 * Each card filters the list to its state, and shows everything again when pressed twice. Props: counts (null while they
 * load), status (the state shown now) and onStatus. No requests.
 */
import { CalendarDaysIcon, CircleCheckIcon, FileIcon, MegaphoneIcon, type LucideIcon } from "lucide-react";
import type { CampaignPage, CampaignQuery, CampaignState } from "../../../frontApisRoute/promotions";
import { number } from "../lib/format";
import styles from "./promotions.module.css";

const CARDS: { state: CampaignState; label: string; text: string; icon: LucideIcon }[] = [
  { state: "running", label: "Active campaigns", text: "Live promotions visible to shoppers on the marketplace.", icon: MegaphoneIcon },
  { state: "scheduled", label: "Scheduled", text: "Campaigns set to go live later on a specific date.", icon: CalendarDaysIcon },
  { state: "draft", label: "Drafts", text: "Work-in-progress campaigns you can edit and publish anytime.", icon: FileIcon },
  { state: "ended", label: "Ended", text: "Completed campaigns that are no longer visible to shoppers.", icon: CircleCheckIcon },
];

export default function CampaignStats({ counts, status, onStatus }: { counts: CampaignPage["counts"] | null; status: CampaignQuery["status"]; onStatus: (status: CampaignQuery["status"]) => void }) {
  return (
    <div className={styles.stats}>
      {CARDS.map(({ state, label, text, icon: Icon }) => (
        <button key={state} type="button" className={styles.stat} data-state={state} aria-pressed={status === state} onClick={() => onStatus(status === state ? "" : state)}>
          <span className={styles.tile} aria-hidden="true"><Icon /></span>
          <span className={styles.statLabel}>{label}</span>
          <strong>{counts ? number(counts[state]) : "–"}</strong>
          <span className={styles.statText}>{text}</span>
        </button>
      ))}
    </div>
  );
}
