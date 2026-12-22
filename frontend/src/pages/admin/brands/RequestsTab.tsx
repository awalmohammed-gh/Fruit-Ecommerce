/**
 * The Requests tab of Admin → Brand Adverts: what businesses sent from /promote-your-brand, newest first, each in full.
 * Module: pages/admin/brands. A request never starts an advert: staff contact the business, then "Add as brand" opens
 * the brand form with the details already typed. Props: enquiries, brands (to see who is already added), onChanged.
 */
import { useState } from "react";
import { InboxIcon, PlusIcon } from "lucide-react";
import Badge, { type Tone } from "../../../components/admin/Badge";
import { Segmented } from "../../../components/admin/Filters";
import Panel from "../../../components/admin/Panel";
import { EmptyState } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import toast, { errorMessage } from "../../../components/toast/toast";
import { brandsApi, placeName, type Brand, type Enquiry } from "../../../frontApisRoute/brands";
import { date } from "../lib/format";
import pages from "../pages.module.css";
import BrandForm from "./BrandForm";
import styles from "./brands.module.css";

const STATUS: Record<Enquiry["status"], { label: string; tone: Tone }> = {
  new: { label: "New", tone: "warning" }, contacted: { label: "Contacted", tone: "info" }, closed: { label: "Closed", tone: "neutral" },
};
type Show = "open" | "closed";
const sameName = (one: string, two: string) => one.trim().toLowerCase() === two.trim().toLowerCase();

export default function RequestsTab({ enquiries, brands, onChanged }: { enquiries: Enquiry[]; brands: Brand[]; onChanged: () => void }) {
  const [show, setShow] = useState<Show>("open");
  const [adding, setAdding] = useState<Enquiry | null>(null);
  const [busy, setBusy] = useState("");
  const rows = enquiries.filter((row) => (row.status === "closed") === (show === "closed"));
  const setStatus = async (row: Enquiry, status: Enquiry["status"]) => {
    if (busy) return;
    setBusy(row._id);
    try {
      toast.success((await brandsApi.setEnquiry(row._id, status)).message);
      onChanged();
    } catch (failure) { toast.error(errorMessage(failure, "Unable to update the request")); } finally { setBusy(""); }
  };
  return (
    <Panel title="Requests" description="Sent from the store's Advertise your brand page. Nothing starts by itself: contact the business first.">
      <Segmented label="Show" value={show} onChange={setShow} options={[{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }]} />
      {rows.length === 0 && <EmptyState icon={InboxIcon} title={show === "open" ? "No open requests" : "No closed requests"} />}
      <ul className={styles.requests}>
        {rows.map((row) => (
          <li key={row._id} className={styles.request}>
            <div className={styles.requestHead}>
              <div className={ui.cellStack}><h3 className={styles.requestName}>{row.company}</h3><span className={ui.cellSecondary}>{date(row.createdAt, true)}{row.handledBy && ` · handled by ${row.handledBy}`}</span></div>
              <Badge tone={STATUS[row.status].tone}>{STATUS[row.status].label}</Badge>
            </div>
            <p className={styles.message}>{row.message}</p>
            <dl className={pages.factList}>
              <div><dt>Contact</dt><dd>{row.contactName}</dd></div>
              <div><dt>Phone</dt><dd><a href={`tel:${row.phone.replace(/[^\d+]/g, "")}`}>{row.phone}</a></dd></div>
              <div><dt>Email</dt><dd><a href={`mailto:${row.email}`}>{row.email}</a></dd></div>
              {row.website && <div><dt>Website</dt><dd><a href={row.website} target="_blank" rel="noopener noreferrer nofollow">{row.website}</a></dd></div>}
              <div><dt>Where</dt><dd>{row.places.map(placeName).join(", ") || "Not sure yet"}</dd></div>
              {row.when && <div><dt>When</dt><dd>{row.when}</dd></div>}
              {row.budget && <div><dt>Budget</dt><dd>{row.budget}</dd></div>}
            </dl>
            <div className={styles.buttons}>
              {row.status !== "closed" && !brands.some((brand) => sameName(brand.name, row.company)) &&
                <button type="button" className={`${ui.button} ${ui.primary} ${ui.small}`} onClick={() => setAdding(row)}><PlusIcon aria-hidden="true" /> Add as brand</button>}
              {row.status === "new" && <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={busy === row._id} onClick={() => { void setStatus(row, "contacted"); }}>Mark as contacted</button>}
              {row.status !== "closed"
                ? <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} disabled={busy === row._id} onClick={() => { void setStatus(row, "closed"); }}>Close</button>
                : <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} disabled={busy === row._id} onClick={() => { void setStatus(row, "contacted"); }}>Open again</button>}
            </div>
          </li>
        ))}
      </ul>
      {adding && <BrandForm brand={null} onClose={() => setAdding(null)} onSaved={onChanged}
        start={{ name: adding.company, contactName: adding.contactName, email: adding.email, phone: adding.phone, website: adding.website }} />}
    </Panel>
  );
}
