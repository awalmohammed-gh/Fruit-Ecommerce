/**
 * ListingPath: the road every vendor's listing takes, Draft, then In review, then Live, with what is off the road beside
 * it (reported, rejected, removed, archived). Each stop shows its count and opens its list. Module: pages/admin/catalogue.
 * Props: state (the list that is open), counts (undefined while loading), onChange(state).
 */
import { ArchiveIcon, ChevronRightIcon, FlagIcon, LayersIcon, PencilLineIcon, SearchCheckIcon, StoreIcon, Trash2Icon, Undo2Icon, type LucideIcon } from "lucide-react";
import type { ListingState } from "../../../frontApisRoute/marketplaceListings";
import { number } from "../lib/format";
import styles from "./vendors.module.css";

type Stop = { state: ListingState; label: string; text?: string; icon: LucideIcon };
const ROAD: Stop[] = [
  { state: "draft", label: "Drafts", text: "Vendors are still writing", icon: PencilLineIcon },
  { state: "review", label: "In review", text: "Waiting for you", icon: SearchCheckIcon },
  { state: "live", label: "Live", text: "Shoppers can buy", icon: StoreIcon },
];
const BESIDE: Stop[] = [
  { state: "reported", label: "Reported", icon: FlagIcon }, { state: "rejected", label: "Rejected", icon: Undo2Icon },
  { state: "removed", label: "Removed", icon: Trash2Icon }, { state: "archived", label: "Archived", icon: ArchiveIcon }, { state: "all", label: "All listings", icon: LayersIcon },
];

export default function ListingPath({ state, counts, onChange }: { state: ListingState; counts: Record<ListingState, number> | undefined; onChange: (state: ListingState) => void }) {
  const stop = ({ state: value, label, text, icon: Icon }: Stop) => (
    <button key={value} type="button" role="tab" aria-selected={state === value} data-stop={value} data-some={counts?.[value] ? "" : undefined} onClick={() => onChange(value)}>
      <span aria-hidden="true"><Icon /></span>
      <b>{label}{text && <small>{text}</small>}</b>
      <strong>{counts ? number(counts[value]) : "–"}</strong>
      {value !== "live" && text && <ChevronRightIcon aria-hidden="true" />}
    </button>
  );
  return (
    <div className={styles.path} role="tablist" aria-label="Listing status">
      <div className={styles.road} role="presentation">{ROAD.map(stop)}</div>
      <div className={styles.beside} role="presentation">{BESIDE.map(stop)}</div>
    </div>
  );
}
