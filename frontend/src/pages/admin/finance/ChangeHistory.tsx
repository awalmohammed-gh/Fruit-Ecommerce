/** Who last changed a finance rule, and the earlier values folded under it. Module: admin, finance. Nothing when it was never changed. */
import { date } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";

interface ChangeHistoryProps<T> { by: string | null; at: string | null; history: T[]; describe: (entry: T) => string }

export default function ChangeHistory<T extends { by: string; at: string }>({ by, at, history, describe }: ChangeHistoryProps<T>) {
  if (!at || !history.length) return null;
  return (
    <details>
      <summary className={ui.hint} style={{ cursor: "pointer" }}>Last changed {date(at, true)} by {by}</summary>
      <ul className={ui.cellStack} style={{ marginTop: 8 }}>{history.slice(0, 10).map((entry) => <li key={entry.at} className={ui.cellSecondary}>{date(entry.at, true)}: {describe(entry)} ({entry.by})</li>)}</ul>
    </details>
  );
}
