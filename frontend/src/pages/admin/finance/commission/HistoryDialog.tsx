/** Every kept change of one rule, newest first. Module: admin, finance. HistoryTab.tsx shows the changes of all rules. */
import Modal from "../../../../components/admin/Modal";
import { EmptyState } from "../../../../components/admin/States";
import type { RuleChange } from "../../../../frontApisRoute/finance";
import HistoryEntry from "./HistoryEntry";
import styles from "./commission.module.css";

/** The most changes the server keeps for one rule (backend/models/DeliveryRate.ts HISTORY_KEPT). */
const KEPT = 20;

export default function HistoryDialog({ title, history, sizeName, onClose }: { title: string; history: RuleChange[]; sizeName: (id: string) => string | undefined; onClose: () => void }) {
  return (
    <Modal open wide title={`Changes: ${title}`} description="Newest first. Orders already placed kept the percentage they were placed with." onClose={onClose}>
      {!history.length ? <EmptyState title="Never changed" text="Changes appear here with who made them." />
        : <ol className={styles.history}>{history.map((entry, index) => <HistoryEntry key={`${entry.at}-${index}`} entry={entry} before={history[index + 1] ?? null} cut={history.length >= KEPT} sizeName={sizeName} />)}</ol>}
    </Modal>
  );
}
