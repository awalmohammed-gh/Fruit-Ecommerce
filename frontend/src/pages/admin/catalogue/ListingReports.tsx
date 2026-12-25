import { useState } from "react";
import { CheckIcon, LoaderCircleIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Badge from "../../../components/admin/Badge";
import { listingReportsApi, reportReasonLabel } from "../../../frontApisRoute/listingReports";
import { useResource } from "../../../hooks/useResource";
import { date, relativeDate } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "./vendors.module.css";

/**
 * Shopper reports on one listing (Phase 10 step 3), inside the review panel. Props: productId, canDecide (catalog:write
 * may dismiss), onChanged (refreshes the list, counts and sidebar badge). State: note, busy, error.
 * Calls listingReportsApi.forListing and .dismiss. Renders nothing when the listing was never reported; closed reports
 * are folded away under a summary. Reports show the reason, the shopper's note and the date, never who sent them.
 */
export default function ListingReports({ productId, canDecide, onChanged }: { productId: string; canDecide: boolean; onChanged: () => void }) {
  const reports = useResource(`listing-reports:${productId}`, () => listingReportsApi.forListing(productId));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (reports.loading && !reports.data) return <p role="status" className={ui.cellSecondary} style={{ marginTop: 18 }}>Loading reports…</p>;
  if (reports.error && !reports.data) return (
    <div role="alert" style={{ marginTop: 18 }}><p>{reports.error}</p><button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={reports.reload}>Try again</button></div>
  );
  const all = reports.data?.reports ?? [];
  if (!all.length) return null;
  const open = all.filter(report => report.status === "open");
  const closed = all.filter(report => report.status !== "open");

  async function dismiss() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { dismissed } = await listingReportsApi.dismiss(productId, note.trim());
      toast.success(`${dismissed} ${dismissed === 1 ? "report" : "reports"} dismissed`);
      setNote("");
      reports.reload();
      onChanged();
    } catch (failure) {
      setError(errorMessage(failure, "Unable to dismiss these reports"));
      reports.reload();
    } finally {
      setBusy(false);
    }
  }

  const line = (report: (typeof all)[number]) => (
    <li key={report._id}>
      <strong>{reportReasonLabel(report.reason)}</strong>{report.note && <>: {report.note}</>}
      {" · "}<time dateTime={report.createdAt} title={date(report.createdAt, true)}>{relativeDate(report.createdAt)}</time>
      {report.status !== "open" && <><br />{report.status === "dismissed" ? "Dismissed" : "Acted on"}{report.resolvedBy && ` by ${report.resolvedBy}`}{report.resolution && `: ${report.resolution}`}</>}
    </li>
  );

  return (
    <section aria-label="Shopper reports">
      <h3 className={styles.subheading}>Shopper reports {open.length > 0 && <Badge tone="danger" dot={false}>{open.length} open</Badge>}</h3>
      {open.length > 0 ? <ol className={styles.history}>{open.map(line)}</ol> : <p className={ui.cellSecondary}>No open reports.</p>}
      {open.length > 0 && canDecide && (
        <div className={styles.decision} style={{ marginTop: 12, paddingTop: 12 }}>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="dismiss-note">Note for other admins <span className={ui.optional}>optional, never shown to the seller or shopper</span></label>
            <input id="dismiss-note" className={ui.input} maxLength={500} value={note} onChange={event => setNote(event.target.value)} disabled={busy} />
          </div>
          {error && <div className={`${ui.notice} ${ui.noticeError}`} role="alert"><span>{error}</span></div>}
          <div className={styles.buttons}>
            <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy} onClick={() => void dismiss()}>
              {busy ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <CheckIcon aria-hidden="true" />}
              Nothing wrong: dismiss {open.length === 1 ? "the report" : `${open.length} reports`}
            </button>
          </div>
        </div>
      )}
      {closed.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary className={ui.cellSecondary} style={{ cursor: "pointer" }}>Closed reports ({closed.length})</summary>
          <ol className={styles.history} style={{ marginTop: 8 }}>{closed.map(line)}</ol>
        </details>
      )}
    </section>
  );
}
