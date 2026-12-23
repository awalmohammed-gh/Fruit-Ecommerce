/** The Change History tab: the changes of every rule together, newest first. Module: admin, finance. API: financeApi.rateHistory (finance:read). */
import { useState } from "react";
import { HistoryIcon } from "lucide-react";
import Pagination from "../../../../components/admin/Pagination";
import { EmptyState, ErrorState, LoadingState } from "../../../../components/admin/States";
import { financeApi } from "../../../../frontApisRoute/finance";
import { useResource } from "../../../../hooks/useResource";
import HistoryEntry from "./HistoryEntry";
import { PLACE } from "./ruleText";
import styles from "./commission.module.css";

export default function HistoryTab() {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useResource(`admin-rates-history:${page}`, () => financeApi.rateHistory(page));
  if (!data) return error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading the changes" />;
  if (!data.changes.length) return <EmptyState icon={HistoryIcon} title="No changes yet" text="Every saved rule appears here with who changed it." />;
  return (
    <>
      <ol className={`${styles.history} ${styles.historyTab}`}>
        {data.changes.map(({ key, scope, name, sizes, ...change }) => (
          <HistoryEntry key={key} {...change} sizeName={(id) => sizes.find((size) => size._id === id)?.label}
            title={<p className={styles.changed} data-level={scope}><span className={styles.levelTag}>{PLACE[scope]}</span>{scope !== "normal" && <strong>{name ?? "Removed product"}</strong>}</p>} />
        ))}
      </ol>
      <Pagination page={data.pagination.page} totalPages={data.pagination.totalPages} total={data.pagination.total} pageSize={data.pagination.limit} noun="changes" onChange={setPage} />
    </>
  );
}
