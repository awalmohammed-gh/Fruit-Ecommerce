/**
 * Cash missing from riders' hand-ins, until the rider repays it or GreenFarm lets it go. Module: pages/admin/components;
 * a tab of AdminRiderCash. The seller is paid in full either way: this is between GreenFarm and the rider.
 * Props: canWrite (delivery:write: record a repayment), canLetGo (finance:write: give up the money), onChanged.
 * API: riderPaymentsApi.shortages and settle. The server checks both permissions and that nobody settles their own.
 */
import { useState } from "react";
import { HandCoinsIcon } from "lucide-react";
import Badge from "../../../components/admin/Badge";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import FormDialog, { NumberField, RadioList, TextField } from "../../../components/admin/FormDialog";
import { Segmented, Toolbar } from "../../../components/admin/Filters";
import Pagination from "../../../components/admin/Pagination";
import { riderPaymentsApi, type Shortage } from "../../../frontApisRoute/riderPayments";
import { useResource } from "../../../hooks/useResource";
import { useSubmit } from "../../../hooks/useSubmit";
import { date, money } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";

function SettleDialog({ shortage, canLetGo, onClose, onSaved }: { shortage: Shortage; canLetGo: boolean; onClose: () => void; onSaved: () => void }) {
  const rider = shortage.partner?.fullName ?? "The rider";
  const [kind, setKind] = useState<"repaid" | "let-go">("repaid");
  const [amount, setAmount] = useState(String(shortage.left));
  const [note, setNote] = useState("");
  const { busy, error, submit } = useSubmit("Unable to save this");
  const value = Number(amount);
  const ok = value > 0 && value <= shortage.left && Math.round(value * 100) / 100 === value;
  return (
    <FormDialog title={`${money(shortage.left)} missing from ${rider}`} description={`Hand-in of ${date(shortage.createdAt, true)}: ${shortage.reason}`} submitLabel={kind === "repaid" ? "Record repayment" : "Let it go"} danger={kind === "let-go"}
      busy={busy} error={error} disabled={!ok || (kind === "let-go" && !note.trim())} onClose={onClose}
      onSubmit={() => { void submit(() => riderPaymentsApi.settle(shortage._id, { kind, amount: value, note: note.trim() }), onSaved); }}>
      {canLetGo && <RadioList label="What happened?" value={kind} onChange={setKind} disabled={busy} choices={[
        { value: "repaid", label: `${rider} repaid it`, hint: "You have the money in your hands" }, { value: "let-go", label: "GreenFarm lets it go", hint: "GreenFarm loses this money" }]} />}
      <NumberField label="Amount" unit="GHS" value={amount} onChange={setAmount} disabled={busy} invalid={!ok} hint={`Up to ${money(shortage.left)}. A part is fine: the rest stays missing.`} />
      <TextField label={kind === "let-go" ? "Why?" : "Note (optional)"} value={note} onChange={setNote} lines={2} disabled={busy} />
    </FormDialog>
  );
}

interface MissingCashProps { canWrite: boolean; canLetGo: boolean; onChanged: () => void }

export default function MissingCash({ canWrite, canLetGo, onChanged }: MissingCashProps) {
  const [state, setState] = useState<"open" | "settled">("open");
  const [page, setPage] = useState(1);
  const list = useResource(`admin-shortages:${state}:${page}`, () => riderPaymentsApi.shortages(state, page));
  const [settling, setSettling] = useState<Shortage | null>(null);
  const columns: Column<Shortage>[] = [
    { key: "rider", header: "Rider", primary: true, render: (shortage) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{shortage.partner?.fullName ?? "Unknown rider"}</span><span className={ui.cellSecondary}>{date(shortage.createdAt, true)}</span></div> },
    { key: "left", header: "Still missing", align: "right", render: (shortage) => shortage.left ? <strong className={ui.num}>{money(shortage.left)}</strong> : <Badge tone="success">Settled</Badge> },
    { key: "amount", header: "At first", align: "right", render: (shortage) => <span className={ui.num}>{money(shortage.amount)}</span> },
    { key: "reason", header: "What happened", render: (shortage) => <div className={ui.cellStack}><span>{shortage.reason}</span>
      {shortage.entries.map((entry) => <span key={entry.at} className={ui.cellSecondary}>{date(entry.at)}: {money(entry.amount)} {entry.kind === "repaid" ? "repaid" : "let go"}{entry.note && `, ${entry.note}`} ({entry.by})</span>)}</div> },
    { key: "actions", header: "", align: "right", render: (shortage) => canWrite && shortage.left > 0 ? <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => setSettling(shortage)} aria-label={`Settle the missing cash of ${shortage.partner?.fullName ?? "this rider"}`}>Settle</button> : null },
  ];
  const saved = () => { setSettling(null); list.reload(); onChanged(); };
  return (
    <>
      <Toolbar end={<span className={ui.hint}>Sellers still get their full money. This is between GreenFarm and the rider.</span>}>
        <Segmented label="Missing cash shown" value={state} onChange={(next) => { setState(next); setPage(1); }} options={[{ value: "open", label: "Missing" }, { value: "settled", label: "Settled" }]} />
      </Toolbar>
      <DataTable label="Missing cash" columns={columns} rows={list.data?.shortages ?? null} rowKey={(shortage) => shortage._id} loading={list.loading} error={list.error} onRetry={list.reload}
        empty={{ icon: HandCoinsIcon, title: state === "open" ? "No cash is missing" : "Nothing settled yet", text: "When a hand-in is short, the missing cash is kept here until it is settled." }} />
      {list.data && <Pagination page={list.data.pagination.page} totalPages={list.data.pagination.totalPages} total={list.data.pagination.total} pageSize={list.data.pagination.limit} noun="shortages" onChange={setPage} />}
      {settling && <SettleDialog shortage={settling} canLetGo={canLetGo} onClose={() => setSettling(null)} onSaved={saved} />}
    </>
  );
}
