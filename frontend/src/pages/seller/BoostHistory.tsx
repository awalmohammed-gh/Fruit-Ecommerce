/**
 * BoostHistory: the seller's boosts that are over, newest first, each with how often shoppers saw and opened it ("Not
 * counted" for boosts from before counting existed), Boost Again (a new purchase at today's price)
 * and Remove. Module: pages/seller. Parent: SellerBoosts.tsx.
 * Props: boosts (over), owner (may pay and remove), again (what buying one again would do; utils/boostHistory.ts),
 * onAgain, onRemove, empty (what to say when there are none). No requests. The first ten are shown, the rest on request.
 */
import { useState } from "react";
import { MegaphoneIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import Badge from "../../components/admin/Badge";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Panel from "../../components/admin/Panel";
import ui from "../../components/admin/ui.module.css";
import { advertName, BOOST_STATUS, type ProductBoost } from "../../frontApisRoute/boosts";
import { byPlace, seenAndOpened } from "../../utils/boostCounts";
import { canRepeat, type Again } from "../../utils/boostHistory";
import { date, money, plural } from "../admin/lib/format";
import styles from "./SellerBoosts.module.css";

const FIRST = 10;

interface BoostHistoryProps {
  boosts: ProductBoost[]; owner: boolean; again: (boost: ProductBoost) => Again;
  onAgain: (boost: ProductBoost) => void; onRemove: (boost: ProductBoost) => void; empty?: string;
}

export default function BoostHistory({ boosts, owner, again, onAgain, onRemove, empty }: BoostHistoryProps) {
  const [all, setAll] = useState(false);
  const columns: Column<ProductBoost>[] = [
    { key: "product", header: "Boost", primary: true, render: (boost) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{advertName(boost)}</span><span className={ui.cellSecondary}>{boost.kind === "store" ? "Store Boost" : "Product Boost"} · {boost.package.name}, {plural(boost.package.days, "day")}</span></div> },
    { key: "status", header: "Status", render: (boost) => <div className={ui.cellStack}><span><Badge tone={BOOST_STATUS[boost.status].tone}>{BOOST_STATUS[boost.status].label}</Badge></span>{boost.note && <span className={ui.cellSecondary}>{boost.note}</span>}</div> },
    { key: "when", header: "Shown", render: (boost) => boost.startsAt && boost.status === "stopped" ? `From ${date(boost.startsAt)}` : boost.startsAt && boost.endsAt ? `${date(boost.startsAt)} to ${date(boost.endsAt)}` : "Never started" },
    { key: "results", header: "Views", render: (boost) => boost.results
      ? <div className={ui.cellStack}><span className={ui.num}>{seenAndOpened(boost.results)}</span>{boost.results.places.length > 1 && byPlace(boost.results).map(({ name, text }) => <span key={name} className={ui.cellSecondary}>{name}: {text}</span>)}</div>
      : <span className={ui.cellSecondary}>{boost.startsAt ? "Not counted" : "Never shown"}</span> },
    { key: "paid", header: "Paid", align: "right", render: (boost) => boost.payment.paidAt
      ? <div className={ui.cellStack}><strong className={ui.num}>{money(boost.package.price)}</strong><span className={ui.cellSecondary}>{boost.payment.method === "earnings" ? "From earnings" : `Mobile money ${boost.payment.phone ?? ""}`}</span></div>
      : <span className={ui.cellSecondary}>Nothing</span> },
    ...(owner ? [{ key: "actions", header: "", render: (boost: ProductBoost) => {
      const next = canRepeat(boost) ? again(boost) : null;
      return (
        <div className={styles.rowActions}>
          {next && (next.reason ? <span className={ui.cellSecondary}>{next.reason}</span>
            : <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} aria-label={`Boost ${advertName(boost)} again`} onClick={() => onAgain(boost)}><RotateCcwIcon size={14} aria-hidden /> Boost Again</button>)}
          <button type="button" className={ui.iconButton} title="Remove from this list" aria-label={`Remove the boost for ${advertName(boost)}`} onClick={() => onRemove(boost)}><Trash2Icon aria-hidden /></button>
        </div>
      );
    } }] : []),
  ];
  return (
    <Panel flush title="History" description="Boosts that are over, newest first. Boost Again is a new payment at today's price.">
      <DataTable label="Boost history" columns={columns} rows={all ? boosts : boosts.slice(0, FIRST)} rowKey={(boost) => boost._id} empty={{ icon: MegaphoneIcon, title: "Nothing here yet", text: empty }} />
      {!all && boosts.length > FIRST && <div className={styles.more}><button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setAll(true)}>Show all {boosts.length}</button></div>}
    </Panel>
  );
}
