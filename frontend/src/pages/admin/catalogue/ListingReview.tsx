/**
 * ListingReview: the window where GreenFarm looks at one vendor's listing and decides. Module: pages/admin/catalogue.
 * Shows the listing as shoppers would see it (every photo, and each size with its price and stock), who sells it, its
 * reports and history, and, for staff with catalog:write, the decision buttons.
 * API: marketplaceListingsApi.detail and moderate. A decision carries the revision that was read (updatedAt), so a listing
 * the vendor changed meanwhile is refused (409) instead of approved unseen. Nothing here edits the vendor's own text,
 * photos or price: when something is wrong, the vendor gets the reason and fixes it.
 */
import { useState } from "react";
import { ArrowUpRightIcon, CheckIcon, LoaderCircleIcon, RotateCcwIcon, Undo2Icon, XIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Badge from "../../../components/admin/Badge";
import Modal from "../../../components/admin/Modal";
import { ApiError } from "../../../frontApisRoute/client";
import { adminCan } from "../../../frontApisRoute/auth";
import { marketplaceListingsApi, type ListingEvent, type MarketplaceListing, type MarketplaceListingDetail, type ModerationStatus } from "../../../frontApisRoute/marketplaceListings";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { useResource } from "../../../hooks/useResource";
import { sizedImage } from "../../../utils/links";
import { listPricePrefix, optionsOf, unitText } from "../../../utils/sellingOptions";
import { date, money, plural, relativeDate } from "../lib/format";
import { listingState, sellerHold } from "../lib/listingState";
import { useLowStockThreshold } from "../lib/settings";
import ListingReports from "./ListingReports";
import OptionChips from "./OptionChips";
import ui from "../../../components/admin/ui.module.css";
import styles from "./vendors.module.css";

/** Common reasons to send a listing back, to press instead of typing. They can still be changed. */
const REASONS = [
  "The photo doesn't show the product clearly. Please add a bright photo of the product itself.",
  "The description is too short. Please say what it is, where it comes from and how fresh it is.",
  "The price doesn't fit the size. Please check the price of each size.",
  "This is in the wrong category. Please choose the category it belongs to.",
];

/** The decisions that make sense for a listing's current moderation status. */
function decisionsFor(status: ModerationStatus): { status: ModerationStatus; label: string; kind: "primary" | "secondary" | "danger" }[] {
  if (status === "removed") return [{ status: "approved", label: "Reinstate", kind: "primary" }];
  const approve = status === "approved" ? [] : [{ status: "approved" as const, label: "Approve", kind: "primary" as const }];
  const reject = status === "rejected" ? [] : [{ status: "rejected" as const, label: status === "approved" ? "Send back to seller" : "Reject", kind: "secondary" as const }];
  return [...approve, ...reject, { status: "removed", label: "Remove from store", kind: "danger" }];
}

/** One history line in plain words. */
function eventText(event: ListingEvent) {
  if (event.action === "product-created") return "Seller created the listing";
  if (event.action === "product-updated") return "Seller edited the listing";
  if (event.action === "product-archived") return "Seller archived the listing";
  const decision = { approved: "Approved", rejected: "Rejected", removed: "Removed", pending: "Sent back to review" }[event.moderationStatus ?? "pending"];
  return `${decision} by ${event.by}${event.reason ? `: ${event.reason}` : ""}`;
}

interface ReviewProps {
  id: string;
  /** Category names by slug. */
  categoryName: (slug: string) => string;
  /** The next listing on the current page, offered after a decision. */
  next: MarketplaceListing | null;
  onOpen: (id: string) => void;
  onChanged: () => void;
  onClose: () => void;
}

/** State: the photo shown large, the reason, busy, the error (stale is a 409), and whether a decision was just made. */
export default function ListingReview({ id, categoryName, next, onOpen, onChanged, onClose }: ReviewProps) {
  const { admin } = useAdminAuth();
  const canDecide = adminCan(admin, "catalog:write");
  const detail = useResource(`marketplace-listing:${id}`, () => marketplaceListingsApi.detail(id));
  const threshold = useLowStockThreshold();
  const [photo, setPhoto] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [decided, setDecided] = useState(false);
  // Bumped after a decision, so the reports section reloads (rejecting or removing closes open reports).
  const [revision, setRevision] = useState(0);
  const product: MarketplaceListingDetail | undefined = detail.data?.product;
  const seller = detail.data?.seller ?? null;

  async function decide(moderationStatus: ModerationStatus) {
    if (!product || busy) return;
    const needsReason = moderationStatus === "rejected" || moderationStatus === "removed";
    if (needsReason && !reason.trim()) { setError("Write a reason for the seller first. They see it on the listing."); return; }
    setBusy(true);
    setError("");
    try {
      await marketplaceListingsApi.moderate(product.vendorId, product._id, {
        moderationStatus, updatedAt: product.updatedAt, ...(needsReason && { reason: reason.trim() }),
      });
      const done = { approved: product.moderationStatus === "removed" ? "reinstated" : "approved", rejected: "sent back to the seller", removed: "removed from the store", pending: "returned to review" }[moderationStatus];
      toast.success(`${product.name} ${done}`);
      setReason("");
      setDecided(true);
      setRevision(value => value + 1);
      detail.reload();
      onChanged();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) setStale(true);
      setError(errorMessage(failure, "Unable to save this decision"));
    } finally {
      setBusy(false);
    }
  }

  const state = product ? listingState(product) : null, photos = product ? [product.image, ...product.gallery] : [], shown = photos.includes(photo) ? photo : product?.image ?? "";
  const switchedOff = product ? optionsOf(product).filter(option => option.isActive === false).length : 0;
  const hold = sellerHold(seller);
  const footer = (
    <>
      {decided && next && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => onOpen(next._id)}>Next: {next.name}</button>}
      <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={busy}>Close</button>
    </>
  );

  return (
    <Modal open wide busy={busy} onClose={onClose} title={product ? product.name : "Vendor's listing"}
      description={seller ? `Listed by ${seller.name}` : undefined} footer={footer}>
      {detail.loading && !product ? <p role="status">Loading listing…</p> : detail.error && !product ? (
        <div role="alert"><p>{detail.error}</p><button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={detail.reload}>Try again</button></div>
      ) : product && state && (
        <>
          <div className={styles.preview}>
            <div>
              <img className={styles.photo} src={sizedImage(shown, 640)} alt={product.name} width="280" height="280" />
              {photos.length > 1 && <div className={styles.gallery}>{photos.map((address, index) => (
                <button key={address} type="button" aria-label={`Show photo ${index + 1} of ${photos.length}`} aria-pressed={address === shown} onClick={() => setPhoto(address)}><img src={sizedImage(address, 120)} alt="" width="52" height="52" /></button>
              ))}</div>}
            </div>
            <div>
              <div className={styles.seller}><Badge tone={state.tone}>{state.label}</Badge>{product.isOrganic && <Badge tone="success" dot={false}>Organic</Badge>}</div>
              <p className={styles.meta}>{categoryName(product.category)} · {unitText(product)}</p>
              <p className={styles.big}>{listPricePrefix(product)}{money(product.price)}{product.discount > 0 && product.originalPrice !== undefined && <span className={ui.strike}>{money(product.originalPrice)}</span>}
                {product.discount > 0 && <Badge tone="deal" dot={false}>{product.discount}% off</Badge>}</p>
              <p className={styles.text}>{product.description || "No description."}</p>
              <h3 className={styles.subheading}>What shoppers can choose</h3>
              <OptionChips product={product} threshold={threshold} />
              {switchedOff > 0 && <p className={styles.meta}>{plural(switchedOff, "more size")} switched off by the vendor.</p>}
              {product.storage && <><h3 className={styles.subheading}>Storage</h3><p className={styles.text} style={{ marginTop: 0 }}>{product.storage}</p></>}
            </div>
          </div>

          <dl className={styles.facts}>
            <div><dt>Vendor</dt><dd>
              <span className={styles.seller}>{seller?.name ?? "Unknown"}{seller?.trustedSeller && <Badge tone="success" dot={false}>Trusted</Badge>}</span>
              {seller && !hold && <a className={styles.link} href={`/vendors/${seller.slug}`} target="_blank" rel="noreferrer">View store <ArrowUpRightIcon aria-hidden="true" /></a>}
              {hold && <span className={ui.cellSecondary}>{hold}: nothing they list shows in the store</span>}
            </dd></div>
            <div><dt>Last changed</dt><dd>{date(product.updatedAt, true)}</dd></div>
            <div><dt>Listed</dt><dd>{date(product.createdAt)}</dd></div>
            {(product.seoTitle || product.seoDescription) && <div><dt>Search engine text</dt><dd>{[product.seoTitle, product.seoDescription].filter(Boolean).join(" — ")}</dd></div>}
            {state.label === "Live" && !hold && product.slug && <div><dt>In the store</dt><dd><a className={styles.link} href={`/products/${product.slug}`} target="_blank" rel="noreferrer">Open product page <ArrowUpRightIcon aria-hidden="true" /></a></dd></div>}
          </dl>

          {product.moderationNote && <div className={ui.notice} style={{ marginTop: 18 }}><span><strong>{product.moderationStatus === "pending" ? "Why it waits for you:" : "GreenFarm's note to the vendor:"}</strong> {product.moderationNote}</span></div>}

          <ListingReports key={revision} productId={product._id} canDecide={canDecide} onChanged={onChanged} />

          <h3 className={styles.subheading}>History</h3>
          {detail.data?.history.length ? (
            <ol className={styles.history}>{detail.data.history.map(event => (
              <li key={event._id}>{eventText(event)} · <time dateTime={event.createdAt} title={date(event.createdAt, true)}>{relativeDate(event.createdAt)}</time></li>
            ))}</ol>
          ) : <p className={ui.cellSecondary}>No recorded changes yet.</p>}

          {canDecide ? (
            <section className={styles.decision} aria-label="Decision">
              <p className={ui.hint} style={{ margin: 0 }}>
                {product.moderationStatus === "removed"
                  ? "Reinstating lets the seller edit and publish this listing again. If it's published, it goes live straight away."
                  : "Approving puts a published listing in the store. Rejecting asks the seller to fix it. Removing takes it down for good: the seller can't republish it. Rejecting or removing also closes any open shopper reports. You can't change the seller's price, text or photos here."}
              </p>
              {product.moderationStatus !== "removed" && (
                <div className={ui.field}>
                  <div className={styles.reasons} role="group" aria-label="Ready reasons">{REASONS.map(text => <button key={text} type="button" aria-pressed={reason === text} onClick={() => { setReason(text); setError(""); }}>{text.split(". ")[0]}</button>)}</div>
                  <label className={ui.label} htmlFor="moderation-reason">Reason for the vendor <span className={ui.optional}>required to reject or remove</span></label>
                  <textarea id="moderation-reason" className={ui.textarea} maxLength={500} value={reason} onChange={event => { setReason(event.target.value); setError(""); }} style={{ minHeight: 76 }} />
                </div>
              )}
              {error && <div className={`${ui.notice} ${ui.noticeError}`} role="alert"><span>{error}</span></div>}
              {stale ? (
                <div className={styles.buttons}>
                  <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => { setStale(false); setError(""); detail.reload(); }}>
                    <RotateCcwIcon aria-hidden="true" /> Load the latest version
                  </button>
                </div>
              ) : (
                <div className={styles.buttons}>
                  {decisionsFor(product.moderationStatus).map(action => (
                    <button key={action.status} type="button" disabled={busy || detail.loading}
                      className={`${ui.button} ${action.kind === "primary" ? ui.primary : action.kind === "danger" ? ui.danger : ui.secondary}`}
                      onClick={() => void decide(action.status)}>
                      {busy ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : action.status === "approved" ? (product.moderationStatus === "removed" ? <Undo2Icon aria-hidden="true" /> : <CheckIcon aria-hidden="true" />) : <XIcon aria-hidden="true" />}
                      {action.label}
                    </button>
                  ))}
                </div>
              )}
            </section>
          ) : <p className={ui.hint}>You can view seller listings. Deciding on them needs catalogue edit permission.</p>}
        </>
      )}
    </Modal>
  );
}

