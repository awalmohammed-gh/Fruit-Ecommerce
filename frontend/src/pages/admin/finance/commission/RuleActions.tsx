/** The buttons beside a rule: its change history for everyone who can look, and Change for the Super Admin. Module: admin, finance. */
import { HistoryIcon, PencilIcon } from "lucide-react";
import ui from "../../../../components/admin/ui.module.css";
import styles from "./commission.module.css";

export default function RuleActions({ name, canWrite, onEdit, onHistory }: { name: string; canWrite: boolean; onEdit: () => void; onHistory: () => void }) {
  return (
    <div className={styles.actions}>
      <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={onHistory} aria-label={`Changes of ${name}`}><HistoryIcon aria-hidden="true" /> History</button>
      {canWrite && <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={onEdit} aria-label={`Change the rule of ${name}`}><PencilIcon aria-hidden="true" /> Change</button>}
    </div>
  );
}
