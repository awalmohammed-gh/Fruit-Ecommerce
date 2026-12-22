/**
 * The Requests tab of Admin → Brand Adverts: what businesses sent from /promote-your-brand, newest first, each in full.
 * Module: pages/admin/brands. A request never starts an advert: staff contact the business, then "Add as brand" opens
 * the brand form with the details already typed, and "Prepare the advert" a campaign draft with the place, days, price
 * and picture it asked for. Closing a request deletes its picture, unless a campaign uses it.
 * Props: settings (the day prices), enquiries, brands (to see who is already added), onChanged.
 */
import { useState } from "react";
import { InboxIcon, PlusIcon } from "lucide-react";
import Badge, { type Tone } from "../../../components/admin/Badge";
import { Segmented } from "../../../components/admin/Filters";
import Panel from "../../../components/admin/Panel";
import { EmptyState } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import toast, { errorMessage } from "../../../components/toast/toast";
import { brandsApi, placeName, type Brand, type BrandSettings, type Enquiry } from "../../../frontApisRoute/brands";
import { cedis, moment } from "../../../utils/brandTimes";
import { date } from "../lib/format";
import pages from "../pages.module.css";
import BrandForm from "./BrandForm";
import CampaignForm from "./CampaignForm";
import styles from "./brands.module.css";

const STATUS: Record<Enquiry["status"], { label: string; tone: Tone }> = {
  new: { label: "New", tone: "warning" }, contacted: { label: "Contacted", tone: "info" }, closed: { label: "Closed", tone: "neutral" },
};
type Show = "open" | "closed";
const sameName = (one: string, two: string) => one.trim().toLowerCase() === two.trim().toLowerCase();

/** The place it chose, or the ones older requests ticked. */
const whereOf = (row: Enquiry) => row.place === "unsure" ? "We choose for them" : row.place ? placeName(row.place) : row.places.map(placeName).join(", ") || "Not sure yet";

export default function RequestsTab({ settings, enquiries, brands, onChanged }: { settings: BrandSettings; enquiries: Enquiry[]; brands: Brand[]; onChanged: () => void }) {
  const [show, setShow] = useState<Show>("open");
  const [adding, setAdding] = useState<Enquiry | null>(null);
  const [preparing, setPreparing] = useState<{ row: Enquiry; brand: Brand } | null>(null);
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
          <li key={row._id} className={styles.request} aria-label={row.company}>
            <div className={styles.requestHead}>
              <div className={ui.cellStack}><h3 className={styles.requestName}>{row.company}</h3><span className={ui.cellSecondary}>{date(row.createdAt, true)}{row.handledBy && ` · handled by ${row.handledBy}`}</span></div>
              <Badge tone={STATUS[row.status].tone}>{STATUS[row.status].label}</Badge>
            </div>
            <p className={styles.message}>{row.message}</p>
            {row.picture && <a href={row.picture} target="_blank" rel="noopener noreferrer"><img src={row.picture} alt={`Sent by ${row.company}`} className={styles.sentPicture} loading="lazy" /></a>}
            <dl className={pages.factList}>
              <div><dt>Contact</dt><dd>{row.contactName}</dd></div>
              <div><dt>Phone</dt><dd><a href={`tel:${row.phone.replace(/[^\d+]/g, "")}`}>{row.phone}</a></dd></div>
              <div><dt>Email</dt><dd><a href={`mailto:${row.email}`}>{row.email}</a></dd></div>
              {row.website && <div><dt>Website</dt><dd><a href={row.website} target="_blank" rel="noopener noreferrer nofollow">{row.website}</a></dd></div>}
              <div><dt>Where</dt><dd>{whereOf(row)}</dd></div>
              {row.startsAt && row.endsAt && <><div><dt>Days</dt><dd>{row.days}</dd></div><div><dt>Starts</dt><dd>{moment(row.startsAt)}</dd></div><div><dt>Ends</dt><dd>{moment(row.endsAt)}</dd></div></>}
              {row.startsAt && row.place !== "unsure" && <div><dt>Price shown</dt><dd>{row.price ? cedis(row.price) : "None yet: send them the price"}</dd></div>}
              {row.when && <div><dt>When</dt><dd>{row.when}</dd></div>}
              {row.budget && <div><dt>Budget</dt><dd>{row.budget}</dd></div>}
            </dl>
            <div className={styles.buttons}>
              {row.status !== "closed" && !brands.some((brand) => sameName(brand.name, row.company)) &&
                <button type="button" className={`${ui.button} ${ui.primary} ${ui.small}`} onClick={() => setAdding(row)}><PlusIcon aria-hidden="true" /> Add as brand</button>}
              {row.status !== "closed" && brands.filter((brand) => brand.status === "active" && sameName(brand.name, row.company)).map((brand) =>
                <button key={brand._id} type="button" className={`${ui.button} ${ui.primary} ${ui.small}`} onClick={() => setPreparing({ row, brand })}><PlusIcon aria-hidden="true" /> Prepare the advert</button>)}
              {row.status === "new" && <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={busy === row._id} onClick={() => { void setStatus(row, "contacted"); }}>Mark as contacted</button>}
              {row.status !== "closed"
                ? <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} disabled={busy === row._id} onClick={() => { void setStatus(row, "closed"); }}>{row.picture ? "Close and delete picture" : "Close"}</button>
                : <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} disabled={busy === row._id} onClick={() => { void setStatus(row, "contacted"); }}>Open again</button>}
            </div>
          </li>
        ))}
      </ul>
      {preparing && <CampaignForm settings={settings} campaign={null} brands={brands} onClose={() => setPreparing(null)} onSaved={onChanged} start={{
        brand: preparing.brand._id, name: `${preparing.row.company} advert`.slice(0, 80), places: preparing.row.place && preparing.row.place !== "unsure" ? [preparing.row.place] : preparing.row.places,
        startsAt: preparing.row.startsAt ?? "T08:00", days: String(preparing.row.days ?? 7), price: preparing.row.price ? String(preparing.row.price) : "", wideImage: preparing.row.picture ?? "", link: preparing.row.website,
      }} />}
      {adding && <BrandForm brand={null} onClose={() => setAdding(null)} onSaved={onChanged}
        start={{ name: adding.company, contactName: adding.contactName, email: adding.email, phone: adding.phone, website: adding.website }} />}
    </Panel>
  );
}
