/**
 * The Requests tab of Admin → Brand Advertising: what businesses sent from /promote-your-brand/start, newest first, each in full
 * and with its advert as shoppers will see it. Module: pages/admin/brands.
 * The Super Admin only says yes (ApproveDialog.tsx) or sends it back with a reason, which the business gets by email.
 * The business then pays with its private link and the advert runs by itself. Marketing can read, mark a request as
 * contacted and close it. Closing or sending back deletes its pictures, unless a campaign uses them. The Super Admin can
 * delete a request that is done.
 * Props: settings (the packages), enquiries, brands, onChanged.
 */
import { useState } from "react";
import { CheckIcon, InboxIcon, Trash2Icon } from "lucide-react";
import Badge, { type Tone } from "../../../components/admin/Badge";
import { Segmented } from "../../../components/admin/Filters";
import FormDialog, { TextField } from "../../../components/admin/FormDialog";
import { ConfirmDialog } from "../../../components/admin/Modal";
import Panel from "../../../components/admin/Panel";
import { EmptyState } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import toast, { errorMessage } from "../../../components/toast/toast";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { brandsApi, placeName, type Brand, type BrandSettings, type Enquiry } from "../../../frontApisRoute/brands";
import { useSubmit } from "../../../hooks/useSubmit";
import { cedis, moment } from "../../../utils/brandTimes";
import { date } from "../lib/format";
import pages from "../pages.module.css";
import AdvertPreview from "./AdvertPreview";
import ApproveDialog from "./ApproveDialog";
import styles from "./brands.module.css";

const STATUS: Record<Enquiry["status"], { label: string; tone: Tone }> = {
  new: { label: "New", tone: "warning" }, contacted: { label: "Contacted", tone: "info" }, approved: { label: "Approved", tone: "success" },
  "sent-back": { label: "Sent back", tone: "neutral" }, closed: { label: "Closed", tone: "neutral" },
};
type Show = "open" | "done";
const isOpen = (row: Enquiry) => row.status === "new" || row.status === "contacted";
/** The places it chose, or the one older requests ticked. */
const whereOf = (row: Enquiry) => row.places.map(placeName).join(", ") || (row.place && row.place !== "unsure" ? placeName(row.place) : "You choose for them");

function SendBack({ row, onClose, onChanged }: { row: Enquiry; onClose: () => void; onChanged: () => void }) {
  const [reason, setReason] = useState("");
  const { busy, error, submit } = useSubmit("Unable to send it back");
  return (
    <FormDialog title={`Send back to ${row.company}?`} submitLabel="Send back" busy={busy} error={error} disabled={reason.trim().length < 5} onClose={onClose}
      description="The business gets your reason by email and can send a new request. The pictures of this one are deleted."
      onSubmit={() => { void submit(() => brandsApi.sendBackEnquiry(row._id, reason.trim()), (result) => { if (!result.emailed) toast.error("Email isn't set up, so please tell the business yourself."); onChanged(); onClose(); }); }}>
      <TextField label="Reason" value={reason} onChange={setReason} max={300} lines={3} disabled={busy} autoFocus hint="5 to 300 characters. Say what they should change." placeholder="The words on the picture are too small to read on a phone." />
    </FormDialog>
  );
}

export default function RequestsTab({ settings, enquiries, brands, onChanged }: { settings: BrandSettings; enquiries: Enquiry[]; brands: Brand[]; onChanged: () => void }) {
  const superAdmin = useAdminAuth().admin?.platformRole === "super-admin";
  const [show, setShow] = useState<Show>("open");
  const [dialog, setDialog] = useState<{ kind: "approve" | "back" | "delete"; row: Enquiry } | null>(null);
  const [busy, setBusy] = useState("");
  const rows = enquiries.filter((row) => isOpen(row) === (show === "open"));
  const run = async (row: Enquiry, action: () => Promise<{ message: string }>) => {
    if (busy) return;
    setBusy(row._id);
    try {
      toast.success((await action()).message);
      setDialog(null);
      onChanged();
    } catch (failure) { toast.error(errorMessage(failure, "Unable to update the request")); } finally { setBusy(""); }
  };
  const setStatus = (row: Enquiry, status: Enquiry["status"]) => run(row, () => brandsApi.setEnquiry(row._id, status));
  return (
    <Panel title="Requests" description={superAdmin ? "Approve an advert and the brand is asked to pay. It then shows by itself." : "The Super Admin approves these. You can contact the business and close what isn't needed."}>
      <Segmented label="Show" value={show} onChange={setShow} options={[{ value: "open", label: "Open" }, { value: "done", label: "Done" }]} />
      {rows.length === 0 && <EmptyState icon={InboxIcon} title={show === "open" ? "No open requests" : "Nothing here yet"} />}
      <ul className={styles.requests}>
        {rows.map((row) => (
          <li key={row._id} className={styles.request} aria-label={row.company}>
            <div className={styles.requestHead}>
              <div className={ui.cellStack}><h3 className={styles.requestName}>{row.company}</h3><span className={ui.cellSecondary}>{date(row.createdAt, true)}{row.handledBy && ` · handled by ${row.handledBy}`}</span></div>
              <Badge tone={STATUS[row.status].tone}>{STATUS[row.status].label}</Badge>
            </div>
            <p className={styles.message}>{row.message}</p>
            {row.reason && <p className={ui.cellSecondary}>Sent back because: {row.reason}</p>}
            {row.design ? row.picture && <a href={row.picture} target="_blank" rel="noopener noreferrer"><img src={row.picture} alt={`Sent by ${row.company} to design with`} className={styles.sentPicture} loading="lazy" /></a>
              : (row.picture || row.phonePicture) && <AdvertPreview wideImage={row.picture || row.phonePicture!} phoneImage={row.phonePicture || row.picture!} alt={row.message.slice(0, 160)} brand={row.company} />}
            <dl className={pages.factList}>
              <div><dt>Contact</dt><dd>{row.contactName}</dd></div>
              <div><dt>Phone</dt><dd><a href={`tel:${row.phone.replace(/[^\d+]/g, "")}`}>{row.phone}</a></dd></div>
              <div><dt>Email</dt><dd><a href={`mailto:${row.email}`}>{row.email}</a></dd></div>
              {row.website && <div><dt>Leads to</dt><dd><a href={row.website} target="_blank" rel="noopener noreferrer nofollow">{row.website}</a></dd></div>}
              <div><dt>Package</dt><dd>{row.packageName ? `${row.packageName}, ${row.days} days` : "Asked you to choose"}</dd></div>
              <div><dt>Where</dt><dd>{whereOf(row)}</dd></div>
              {row.design && <div><dt>Picture</dt><dd>GreenFarm designs it</dd></div>}
              {row.startsAt && <div><dt>Starts</dt><dd>{moment(row.startsAt)}</dd></div>}
              {row.endsAt && <div><dt>Ends</dt><dd>{moment(row.endsAt)}</dd></div>}
              {row.price ? <div><dt>Price</dt><dd>{cedis(row.price)}</dd></div> : row.package && <div><dt>Price</dt><dd>None yet: you type it when you approve</dd></div>}
              {row.when && <div><dt>When</dt><dd>{row.when}</dd></div>}
              {row.budget && <div><dt>Budget</dt><dd>{row.budget}</dd></div>}
            </dl>
            {(row.status !== "approved" || superAdmin) && <div className={styles.buttons}>
              {isOpen(row) && superAdmin && <>
                <button type="button" className={`${ui.button} ${ui.primary} ${ui.small}`} disabled={busy === row._id} onClick={() => setDialog({ kind: "approve", row })}><CheckIcon aria-hidden="true" /> {row.design ? "Add picture and approve" : "Approve"}</button>
                <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={busy === row._id} onClick={() => setDialog({ kind: "back", row })}>Send back</button>
              </>}
              {row.status === "new" && (row.design || !superAdmin) && <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={busy === row._id} onClick={() => { void setStatus(row, "contacted"); }}>Mark as contacted</button>}
              {isOpen(row) ? <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} disabled={busy === row._id} onClick={() => { void setStatus(row, "closed"); }}>{row.picture || row.phonePicture ? "Close and delete pictures" : "Close"}</button>
                : row.status !== "approved" && <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={busy === row._id} onClick={() => { void setStatus(row, "contacted"); }}>Open again</button>}
              {!isOpen(row) && superAdmin && <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} disabled={busy === row._id} onClick={() => setDialog({ kind: "delete", row })}><Trash2Icon aria-hidden="true" /> Delete</button>}
            </div>}
          </li>
        ))}
      </ul>
      {dialog?.kind === "approve" && <ApproveDialog request={dialog.row} settings={settings} brands={brands} onClose={() => setDialog(null)} onChanged={onChanged} />}
      <ConfirmDialog open={dialog?.kind === "delete"} title={`Delete the request from ${dialog?.row.company ?? ""}?`} confirmLabel="Delete request" busy={!!busy}
        message={`It is erased for good with its contact details. You can't bring it back.${dialog?.row.status === "approved" ? " Its campaign and its brand stay." : ""}`}
        onClose={() => setDialog(null)} onConfirm={() => { if (dialog) void run(dialog.row, () => brandsApi.deleteEnquiry(dialog.row._id)); }} />
      {dialog?.kind === "back" && <SendBack row={dialog.row} onClose={() => setDialog(null)} onChanged={onChanged} />}
    </Panel>
  );
}
