/**
 * The Price Ranges tab: the default rule, range by range, today or as planned. Module: admin, finance.
 * Add, edit and delete open the rule editor with that range ready, because a range is saved with the whole rule: the
 * Super Admin sees the gaps, the drops and the start day before anything changes.
 */
import { useState } from "react";
import { HistoryIcon, LayersIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import Badge from "../../../../components/admin/Badge";
import DataTable, { type Column } from "../../../../components/admin/DataTable";
import { Segmented } from "../../../../components/admin/Filters";
import type { CommissionRange, PlaceRule, Rates } from "../../../../frontApisRoute/finance";
import { percentText, split } from "../../../../utils/commission";
import { gapsIn, MAX_RANGES } from "../../../../utils/commissionRanges";
import { date, money } from "../../lib/format";
import PriceLadder from "./PriceLadder";
import type { RuleStart } from "./RuleDialog";
import { rangeText } from "./ruleText";
import ui from "../../../../components/admin/ui.module.css";
import styles from "./commission.module.css";

/** `number` is null for the prices no range holds. */
type Row = Omit<CommissionRange, "rate"> & { rate: number | null; number: number | null };
function rowsOf({ bands, rate }: PlaceRule): Row[] {
  const ranges = bands.map((band, index) => ({ ...band, number: index + 1 }));
  if (!bands.length) return [{ from: 10_000, rate, number: null }];
  const gap = gapsIn(bands).at(-1);
  return gap ? [...ranges, { ...gap, rate, number: null }] : ranges;
}
/** A price in the middle of a range, in whole cedis when there is one; its start when the range has no end. */
function examplePrice({ from, below }: Row) {
  if (below == null) return from / 100;
  const middle = (from + below) / 200, whole = Math.round(middle);
  return whole * 100 >= from && whole * 100 < below ? whole : Math.floor((from + below) / 2) / 100;
}

interface DefaultRangesProps { rates: Rates; canWrite: boolean; onEdit: (open?: RuleStart) => void; onHistory: () => void }

export default function DefaultRanges({ rates: { normal, on, startsAt }, canWrite, onEdit, onHistory }: DefaultRangesProps) {
  const [when, setWhen] = useState<"today" | "planned">("today");
  const planned = when === "planned" ? normal.next : null;
  const rule: PlaceRule = planned ? { rate: planned.rate, bands: planned.bands ?? [] } : normal;
  // A range is edited in the plan when there is one, so one that is only in today's rule can't be opened on its own.
  const editable = normal.next?.bands ?? normal.bands;
  const status = planned ? <Badge tone="info">Planned</Badge> : on ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">{startsAt ? `From ${date(startsAt)}` : "Commission off"}</Badge>;
  const columns: Column<Row>[] = [
    { key: "number", header: "#", optional: true, render: (row) => <span className={styles.rowNumber}>{row.number ?? "–"}</span> },
    { key: "range", header: "Selling price", primary: true, render: (row) => <span className={`${ui.cellPrimary} ${styles.price}`}>{row.number !== null ? rangeText(row) : rule.bands.length ? "All other prices" : "Every price"}</span> },
    { key: "rate", header: "GreenFarm keeps", render: (row) => <span className={styles.rate}>{row.rate === null ? "Nothing" : percentText(row.rate)}</span> },
    { key: "example", header: "Example", render: (row) => { const price = examplePrice(row), { commission, receive } = split(price, row.rate ?? 0); return <div className={`${ui.cellStack} ${ui.num} ${styles.price}`}><span className={ui.cellSecondary}>At {money(price)}</span><span>GreenFarm {money(commission)}</span><span>Seller {money(receive)}</span></div>; } },
    { key: "status", header: "Status", render: () => status },
    ...(canWrite ? [{ key: "actions", header: "Actions", align: "right" as const, render: (row: Row) => {
      const name = row.number === null ? "the percentage for other prices" : rangeText(row), known = editable.some((band) => band.from === row.from);
      return <div className={styles.icons}>
        <button type="button" className={ui.iconButton} aria-label={`Edit ${name}`} title="Edit" onClick={() => onEdit(row.number !== null && known ? { edit: row.from } : undefined)}><PencilIcon aria-hidden="true" /></button>
        {row.number !== null && known && <button type="button" className={`${ui.iconButton} ${styles.delete}`} aria-label={`Delete ${name}`} title="Delete" onClick={() => onEdit({ remove: row.from })}><Trash2Icon aria-hidden="true" /></button>}
      </div>;
    } }] : []),
  ];
  return (
    <>
      <div className={styles.tabHead} data-level="range">
        <span className={styles.tile}><LayersIcon aria-hidden="true" /></span>
        <div className={styles.tabTitle}><h2>Default price ranges</h2><p>For every seller's product, unless a category, product or variant rule says something about its price.</p></div>
        <div className={styles.tabButtons}>
          <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={onHistory} aria-label="Changes of the default rule"><HistoryIcon aria-hidden="true" /> History</button>
          {canWrite && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => onEdit({ add: true })} disabled={editable.length >= MAX_RANGES}><PlusIcon aria-hidden="true" /> Add price range</button>}
        </div>
      </div>
      {normal.next && <div className={styles.when}><Segmented label="Which rule to show" value={when} onChange={setWhen} options={[{ value: "today", label: "Today" }, { value: "planned", label: `From ${date(normal.next.from)}` }]} /><span className={ui.hint}>A change is planned and sellers were told.{canWrite && " Editing changes the plan."}</span></div>}
      {rule.bands.length > 0 && <PriceLadder rule={rule} />}
      <DataTable label="The default rule by price" columns={columns} rows={rowsOf(rule)} rowKey={(row) => (row.number === null ? "other" : String(row.from))} empty={{ title: "No percentage yet" }} />
    </>
  );
}
