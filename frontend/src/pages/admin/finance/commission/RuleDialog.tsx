/**
 * The rule editor: one percentage and its price ranges for one place, with what they mean before saving.
 * Module: admin, finance. Opened from CommissionManagement.tsx and ProductRules.tsx for the Super Admin.
 *
 * It opens on a change already planned when there is one, because saving replaces it. The server checks everything again,
 * refuses the save when someone else changed the rule since, and decides the day it starts.
 */
import { useEffect, useRef, useState } from "react";
import { CopyIcon, PlusIcon, Trash2Icon } from "lucide-react";
import FormDialog, { NumberField, TextField } from "../../../../components/admin/FormDialog";
import { Notice } from "../../../../components/admin/States";
import { financeApi, type PlaceRule } from "../../../../frontApisRoute/finance";
import { useSubmit } from "../../../../hooks/useSubmit";
import { percentText, readPercent, split } from "../../../../utils/commission";
import { costsMore, dropsIn, MAX_RANGES, outsideRanges, readRanges, type RangeRow, type RatePlace } from "../../../../utils/commissionRanges";
import { date, money } from "../../lib/format";
import { cedis, PLACE, plannedText, rangeText, sourceText } from "./ruleText";
import type { RuleTarget } from "./ruleTargets";
import ui from "../../../../components/admin/ui.module.css";
import pages from "../../pages.module.css";
import styles from "./commission.module.css";

const typed = (pesewas: number | null | undefined) => (pesewas == null ? "" : String(pesewas / 100));
const rowsOf = (rule: PlaceRule): RangeRow[] => rule.bands.map((band, id) => ({ id, from: typed(band.from), below: typed(band.below), rate: String(band.rate) }));
const percentOf = (rule: PlaceRule) => (rule.rate === null ? "" : String(rule.rate));
const sums = (price: number, rate: number) => { const { commission, receive } = split(price, rate); return `At ${money(price)}, GreenFarm keeps ${money(commission)} and the seller gets ${money(receive)}.`; };

/** What the typed rule means: prices it leaves out, and prices where a seller earns less by charging more. */
function Meaning({ places }: { places: RatePlace[] }) {
  const outside = outsideRanges(places), drops = dropsIn(places);
  return (
    <>
      {outside.length > 0 && <Notice tone="info"><strong>Prices outside your ranges</strong>
        <ul className={styles.points}>{outside.map(({ found, ...prices }) => <li key={prices.from}>{rangeText(prices)}: {percentText(found.rate)} ({found.from === places[0]!.from ? "the percentage above" : sourceText(found)})</li>)}</ul></Notice>}
      {drops.length > 0 && <Notice><strong>Sellers earn less just above {drops.length === 1 ? "this price" : "these prices"}</strong>
        <ul className={styles.points}>{drops.map((drop) => <li key={drop.at}>At {cedis(drop.at)} they get {cedis(drop.after)}, but at {cedis(drop.at - 1)} they get {cedis(drop.before)}.{drop.enough !== null && ` To earn as much again they must charge ${cedis(drop.enough)}.`}</li>)}</ul></Notice>}
    </>
  );
}

function RangeFields({ row, problem, busy, opened, onChange, onRemove }: { row: RangeRow; problem: string | undefined; busy: boolean; /** The range this dialog was opened for. */ opened: boolean; onChange: (row: RangeRow) => void; onRemove: () => void }) {
  const from = Number(row.from), rate = Number(row.rate);
  const item = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!opened) return;
    // In the next frame: opening the dialog moves the focus to its first field.
    const frame = requestAnimationFrame(() => { item.current?.scrollIntoView({ block: "center" }); item.current?.querySelector("input")?.focus({ preventScroll: true }); });
    return () => cancelAnimationFrame(frame);
  }, [opened]);
  return (
    <li ref={item} className={styles.range}>
      <div className={styles.rangeFields}>
        <NumberField label="From" unit="GHS" value={row.from} onChange={(value) => onChange({ ...row, from: value })} disabled={busy} />
        <NumberField label="Below" unit="GHS" value={row.below} onChange={(value) => onChange({ ...row, below: value })} disabled={busy} placeholder="No end" />
        <NumberField label="GreenFarm keeps" unit="%" value={row.rate} onChange={(value) => onChange({ ...row, rate: value })} disabled={busy} />
        <button type="button" className={ui.iconButton} onClick={onRemove} disabled={busy} aria-label={`Remove the range from ${row.from || "0"}`}><Trash2Icon aria-hidden="true" /></button>
      </div>
      {problem ? <span className={styles.problem} role="alert">{problem}</span> : <span className={ui.hint}>{sums(from || Number(row.below) / 2 || 100, rate)}</span>}
    </li>
  );
}

/** What the dialog opens with: a new range, or one range (by its first price) to change or already taken out. */
export type RuleStart = { add: true } | { edit: number } | { remove: number };
const newRow = (rows: RangeRow[], id: number): RangeRow => ({ id, from: rows.length ? rows.at(-1)!.below : "0", below: "", rate: "" });
/** The rows to begin with, the one to go to, and the range that was taken out. */
function opening(rule: PlaceRule, open: RuleStart | undefined) {
  const rows = rowsOf(rule), at = open && !("add" in open) ? ("edit" in open ? open.edit : open.remove) : null;
  const index = rule.bands.findIndex((band) => band.from === at);
  if (open && "add" in open && rows.length < MAX_RANGES) return { rows: [...rows, newRow(rows, MAX_RANGES)], goTo: MAX_RANGES, removed: null };
  if (index === -1 || !open) return { rows, goTo: null, removed: null };
  return "remove" in open ? { rows: rows.filter((_, position) => position !== index), goTo: null, removed: rule.bands[index]! } : { rows, goTo: index, removed: null };
}

interface RuleDialogProps { target: RuleTarget; open?: RuleStart | undefined; max: number; raisesFrom: string | null; onClose: () => void; onSaved: () => void }

export default function RuleDialog({ target, open, max, raisesFrom, onClose, onSaved }: RuleDialogProps) {
  const { saved, now, general } = target, start = target.planned ?? now;
  const [percent, setPercent] = useState(percentOf(start));
  const [first] = useState(() => opening(start, open));
  const [rows, setRows] = useState(first.rows);
  const [removed, setRemoved] = useState(first.removed);
  const [reason, setReason] = useState("");
  const nextId = useRef(MAX_RANGES);
  const { busy, error, submit } = useSubmit("Unable to save this rule");

  const rate = readPercent(percent, max), wrong = !!percent.trim() && rate === null;
  const { bands, problems } = readRanges(rows, max);
  const ready = !wrong && !problems.size;
  const place: PlaceRule = { rate, bands }, rule = target.input(place);
  const places: RatePlace[] = [{ from: target.from, ...place }, ...general];
  const waits = raisesFrom !== null && target.chains.after(rule).some((after, index) => costsMore(target.chains.now[index]!, after));
  // An empty box means the more general places decide; they may have ranges themselves, so no single number can be shown.
  const without = general.length ? "Empty: the more general rule counts for other prices." : "Empty: GreenFarm keeps nothing at other prices.";

  const reset = () => { setPercent(percentOf(now)); setRows(rowsOf(now)); setRemoved(null); };
  const add = () => { nextId.current += 1; setRows([...rows, newRow(rows, nextId.current)]); };
  // A category, product or size often starts from the ranges that count for it now.
  const example = general.find((entry) => entry.bands.length > 0);
  const change = (row: RangeRow) => setRows(rows.map((entry) => (entry.id === row.id ? row : entry)));

  return (
    <FormDialog wide title={target.title} description={`${target.description} The customer's price doesn't change.`} submitLabel="Save rule" busy={busy} error={error} disabled={!ready} onClose={onClose}
      onSubmit={() => { void submit(() => financeApi.saveRate(target.path, { ...rule, version: saved.version, reason: reason.trim() }), onSaved); }}>
      {saved.next && <Notice tone="info">{plannedText(saved.next)}. Sellers were told. You are changing that plan; saving replaces it.
        {" "}<button type="button" className={pages.textLink} onClick={reset} disabled={busy}>Start from today's rule instead</button></Notice>}
      {removed && <Notice><strong>{rangeText(removed)} is taken out.</strong> Check below what counts for these prices now, then save.</Notice>}
      <NumberField label={rows.length ? "Percentage for other prices" : "Percentage for every price"} unit="%" value={percent} onChange={setPercent} disabled={busy} invalid={wrong} placeholder="Not set"
        hint={wrong ? `From 0 to ${max}, with up to two decimals.` : rate === null ? without : rate === 0 ? "0 means GreenFarm takes nothing." : rows.length ? "For prices outside the ranges below." : sums(100, rate)} />
      <section className={styles.ranges} aria-labelledby="price-ranges">
        <div className={styles.rangesHead}>
          <div><h3 id="price-ranges">Price ranges</h3><p className={ui.hint}>The price of one unit decides, not the total. A price on an edge belongs to the range that starts there.</p></div>
          <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={add} disabled={busy || rows.length >= MAX_RANGES}><PlusIcon aria-hidden="true" /> Add range</button>
        </div>
        {!rows.length && example && <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small} ${styles.copy}`} onClick={() => setRows(rowsOf(example))} disabled={busy}><CopyIcon aria-hidden="true" /> Copy the {PLACE[example.from].toLowerCase()} ranges to start with</button>}
        {rows.length > 0 && <ul className={styles.rangeList}>{rows.map((row) => <RangeFields key={row.id} row={row} problem={problems.get(row.id)} busy={busy} opened={row.id === first.goTo} onChange={change} onRemove={() => setRows(rows.filter((entry) => entry.id !== row.id))} />)}</ul>}
        {rows.length >= MAX_RANGES && <p className={ui.hint}>That is the most ranges one rule can have.</p>}
      </section>
      {ready && <Meaning places={places} />}
      {ready && <p className={styles.timing}>{waits ? <>This takes more from sellers at some prices, so it starts on <strong>{date(raisesFrom)}</strong>. Sellers are told as soon as you save.</> : <>This starts <strong>as soon as you save</strong>. Orders already placed don't change.</>}</p>}
      <TextField label="Reason (optional)" value={reason} onChange={setReason} disabled={busy} placeholder="Why you are changing this" hint="Kept in the change history for staff. Sellers don't see it." />
    </FormDialog>
  );
}
