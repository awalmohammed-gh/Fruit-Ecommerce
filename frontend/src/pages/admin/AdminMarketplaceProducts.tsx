/**
 * Admin "Vendors Products" page (/admin/marketplace/products, Phase 10 step 2): every independent seller's
 * listings and the review queue. Kept separate from GreenFarm's own Products page, which still manages GreenFarm's
 * catalogue. Module: marketplace moderation (platform side).
 *
 * State (all in the URL, so a view can be shared and the back button works): state (the tab; "review" by default),
 * vendor, category, q (search), page, and review (the listing open in the review panel).
 * Hooks: useResource (listings, counts, categories, one listing's detail), useAdminAuth (to show decision buttons only
 * to catalog:write), useAdminPreferences (page size), useAdminStats (refreshes the sidebar's review-queue badge).
 * API calls: marketplaceListingsApi.list / summary / detail / moderate, listingReportsApi.forListing / dismiss, and
 * categoriesApi.list (public names, so an
 * operator without categories:manage still sees category names).
 * Children: PageHeader, Panel, Tabs, Toolbar, SearchInput, Select, DataTable, Pagination, Modal, Badge, Thumb.
 * Loading, error and empty states: the table's skeleton, error with retry, and an empty message per tab; the review
 * panel shows its own loading and error (with retry) and explains a 409 (the seller changed the listing meanwhile).
 *
 * Security: display only. The server enforces catalog:read to look and catalog:write to decide, keeps GreenFarm's
 * own products out, and requires a reason to reject or remove. This page has no way to edit a seller's price, text,
 * photos or business details: if something is wrong, the admin rejects with a reason and the seller fixes it.
 * Phase 10 step 3: a "Reported" tab (listings with open shopper reports, most-reported first), a report count on each
 * row, and a reports section in the review panel (ListingReports) where catalog:write can dismiss open reports.
 * Reports never show who sent them. Rejecting or removing a listing closes its open reports on the server.
 * Not reusable elsewhere; ListingReview and ListingReports are internal to this page.
 * Phase 14: listingState moved to lib/listingState.ts, shared with the seller page's Products tab.
 */
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowUpRightIcon, CheckIcon, FlagIcon, LoaderCircleIcon, RotateCcwIcon, SearchCheckIcon, ShieldCheckIcon, StoreIcon, Undo2Icon, XIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Pagination from "../../components/admin/Pagination";
import Modal from "../../components/admin/Modal";
import Thumb from "../../components/admin/Thumb";
import Badge from "../../components/admin/Badge";
import { SearchInput, Select, Tabs, Toolbar } from "../../components/admin/Filters";
import { ApiError } from "../../frontApisRoute/client";
import { categoriesApi } from "../../frontApisRoute/categories";
import { adminCan } from "../../frontApisRoute/auth";
import {
  marketplaceListingsApi, type ListingEvent, type ListingSeller, type ListingState, type MarketplaceListing,
  type MarketplaceListingDetail, type ModerationStatus,
} from "../../frontApisRoute/marketplaceListings";
import { listingReportsApi, reportReasonLabel } from "../../frontApisRoute/listingReports";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useAdminPreferences } from "../../context/AdminPreferencesContext";
import { useResource } from "../../hooks/useResource";
import { adminLive, PRODUCT_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import { useAdminStats } from "./lib/AdminStats";
import { listingState } from "./lib/listingState";
import { date, money, number, relativeDate } from "./lib/format";
import { sizedImage } from "../../utils/links";
import { listPricePrefix, optionsOf, unitText } from "../../utils/sellingOptions";
import ui from "../../components/admin/ui.module.css";
import styles from "./AdminMarketplaceProducts.module.css";

const TABS: { value: ListingState; label: string }[] = [
  { value: "review", label: "In review" },
  { value: "reported", label: "Reported" },
  { value: "live", label: "Live" },
  { value: "draft", label: "Drafts" },
  { value: "rejected", label: "Rejected" },
  { value: "removed", label: "Removed" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
];

const EMPTY: Record<ListingState, string> = {
  review: "Nothing is waiting for review.",
  reported: "No shopper has reported a listing.",
  live: "No seller listings are live.",
  draft: "No seller has a draft listing.",
  rejected: "No listings are waiting for a seller's fix.",
  removed: "GreenFarm hasn't removed any listing.",
  archived: "No seller has archived a listing.",
  all: "No seller has listed a product yet.",
};

/** A listing's state, in the same order of precedence the server's filters use. */

/** Why a seller can't sell right now, if they can't (their listings then stay out of the store). */
function sellerHold(seller: ListingSeller | null) {
  if (!seller) return "Seller record missing";
  if (seller.status !== "approved") return `Seller ${seller.status}`;
  if (seller.operationalStatus === "paused") return "Seller paused";
  return "";
}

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

/**
 * The review panel: the listing as shoppers would see it, its seller and history, and (for catalog:write) the
 * decision buttons. State: reason, busy, error (stale is a 409: the seller changed the listing after it was loaded).
 * Calls marketplaceListingsApi.detail and .moderate. Decisions use the revision that was loaded (updatedAt).
 */
function ListingReview({ id, categoryName, next, onOpen, onChanged, onClose }: ReviewProps) {
  const { admin } = useAdminAuth();
  const canDecide = adminCan(admin, "catalog:write");
  const detail = useResource(`marketplace-listing:${id}`, () => marketplaceListingsApi.detail(id));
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

  const state = product ? listingState(product) : null;
  const hold = sellerHold(seller);
  const footer = (
    <>
      {decided && next && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => onOpen(next._id)}>Next: {next.name}</button>}
      <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose} disabled={busy}>Close</button>
    </>
  );

  return (
    <Modal open wide busy={busy} onClose={onClose} title={product ? product.name : "Seller listing"}
      description={seller ? `Listed by ${seller.name}` : undefined} footer={footer}>
      {detail.loading && !product ? <p role="status">Loading listing…</p> : detail.error && !product ? (
        <div role="alert"><p>{detail.error}</p><button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={detail.reload}>Try again</button></div>
      ) : product && state && (
        <>
          <div className={styles.preview}>
            <div>
              <img className={styles.photo} src={sizedImage(product.image, 480)} alt={product.name} width="220" height="220" />
              {product.gallery.length > 0 && <div className={styles.gallery}>{product.gallery.map(photo => <Thumb key={photo} src={photo} size={48} />)}</div>}
            </div>
            <div>
              <div className={styles.seller}><Badge tone={state.tone}>{state.label}</Badge>{product.isOrganic && <Badge tone="success" dot={false}>Organic</Badge>}</div>
              <p className={styles.meta}>{categoryName(product.category)} · {unitText(product)}</p>
              <p className={styles.price}>{listPricePrefix(product)}{money(product.price)}{product.discount > 0 && product.originalPrice !== undefined && <span className={ui.strike}>{money(product.originalPrice)}</span>}
                {product.discount > 0 && <Badge tone="deal" dot={false}>{product.discount}% off</Badge>}</p>
              <p className={styles.text}>{product.description || "No description."}</p>
              {product.storage && <><h3 className={styles.subheading}>Storage</h3><p className={styles.text} style={{ marginTop: 0 }}>{product.storage}</p></>}
            </div>
          </div>

          <dl className={styles.facts}>
            <div><dt>Seller</dt><dd>
              <span className={styles.seller}>{seller?.name ?? "Unknown"}{seller?.trustedSeller && <Badge tone="success" dot={false}>Trusted</Badge>}</span>
              {seller && !hold && <a className={styles.link} href={`/vendors/${seller.slug}`} target="_blank" rel="noreferrer">View store <ArrowUpRightIcon aria-hidden="true" /></a>}
              {hold && <span className={ui.cellSecondary}>{hold}: nothing they list shows in the store</span>}
            </dd></div>
            <div><dt>Stock</dt><dd>{number(product.stock)}</dd></div>
            {optionsOf(product).length > 1 && <div><dt>Selling options</dt><dd>{optionsOf(product).map(option => <span key={option._id} className={ui.cellSecondary} style={{ display: "block" }}>
              {option.label}: {money(option.price)}, {number(option.stock)} in stock{option.isActive === false ? " (switched off)" : ""}
            </span>)}</dd></div>}
            <div><dt>Last changed</dt><dd>{date(product.updatedAt, true)}</dd></div>
            <div><dt>Listed</dt><dd>{date(product.createdAt)}</dd></div>
            {(product.seoTitle || product.seoDescription) && <div><dt>Search engine text</dt><dd>{[product.seoTitle, product.seoDescription].filter(Boolean).join(" — ")}</dd></div>}
            {state.label === "Live" && !hold && product.slug && <div><dt>In the store</dt><dd><a className={styles.link} href={`/products/${product.slug}`} target="_blank" rel="noreferrer">Open product page <ArrowUpRightIcon aria-hidden="true" /></a></dd></div>}
          </dl>

          {product.moderationNote && <div className={ui.notice} style={{ marginTop: 18 }}><span><strong>{product.moderationStatus === "pending" ? "Why it waits for you:" : "GreenFarm's note to the seller:"}</strong> {product.moderationNote}</span></div>}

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
                  <label className={ui.label} htmlFor="moderation-reason">Reason for the seller <span className={ui.optional}>required to reject or remove</span></label>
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

/**
 * Shopper reports on one listing (Phase 10 step 3), inside the review panel. Props: productId, canDecide (catalog:write
 * may dismiss), onChanged (refreshes the list, counts and sidebar badge). State: note, busy, error.
 * Calls listingReportsApi.forListing and .dismiss. Renders nothing when the listing was never reported; closed reports
 * are folded away under a summary. Reports show the reason, the shopper's note and the date, never who sent them.
 */
function ListingReports({ productId, canDecide, onChanged }: { productId: string; canDecide: boolean; onChanged: () => void }) {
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

export default function AdminMarketplaceProducts() {
  const { preferences } = useAdminPreferences();
  const pageSize = preferences.pageSize;
  const stats = useAdminStats();
  const [params, setParams] = useSearchParams();
  const state = TABS.find(tab => tab.value === params.get("state"))?.value ?? "review";
  const filters = { vendor: params.get("vendor") ?? "", category: params.get("category") ?? "", q: params.get("q") ?? "" };
  const page = Math.max(1, Number(params.get("page")) || 1);
  const reviewing = params.get("review");
  const query = { state, ...filters, page, limit: pageSize };
  const listings = useResource(`marketplace-listings:${JSON.stringify(query)}`, () => marketplaceListingsApi.list(query));
  const summary = useResource(`marketplace-listing-counts:${filters.vendor}`, () => marketplaceListingsApi.summary(filters.vendor || undefined));
  // New and changed seller listings, and decisions made by other staff, show within seconds. A listing open for review
  // stays as it is.
  const { admin } = useAdminAuth();
  const { reload: reloadListings } = listings, { reload: reloadSummary } = summary;
  useLiveChanges(adminCan(admin, ...PRODUCT_DUTIES) ? adminLive(admin?._id) : null, "products", () => { reloadListings(); reloadSummary(); });
  const categories = useResource("public-categories", () => categoriesApi.list());
  const categoryName = (slug: string) => categories.data?.categories.find(category => category.slug === slug)?.name ?? slug;
  const hasFilters = Boolean(filters.vendor || filters.category || filters.q);

  const setParam = (key: string, value: string) => {
    setParams(current => {
      const next = new URLSearchParams(current);
      if (value && !(key === "state" && value === "review")) next.set(key, value); else next.delete(key);
      if (key !== "page" && key !== "review") next.delete("page");
      return next;
    }, { replace: key !== "page" && key !== "review" });
  };
  const afterDecision = () => { listings.reload(); summary.reload(); stats.refresh("listings"); };

  const rows = listings.data?.products ?? null;
  const nextAfter = (id: string) => {
    if (!rows) return null;
    const index = rows.findIndex(row => row._id === id);
    return rows.slice(index + 1).find(row => row._id !== id) ?? null;
  };

  const columns: Column<MarketplaceListing>[] = [
    {
      key: "product", header: "Listing", primary: true, render: listing => (
        <div className={ui.productCell}>
          <Thumb src={listing.image} />
          <div className={ui.cellStack}>
            <button type="button" className={`${ui.cellPrimary} ${ui.clickable}`} style={{ background: "none", border: 0, padding: 0, textAlign: "left", cursor: "pointer" }}
              onClick={() => setParam("review", listing._id)}>{listing.name}</button>
            <span className={ui.cellSecondary}>{categoryName(listing.category)} · {unitText(listing)}{listing.isOrganic ? " · Organic" : ""}</span>
          </div>
        </div>
      ),
    },
    {
      key: "seller", header: "Seller", render: listing => {
        const hold = sellerHold(listing.seller);
        return <div className={ui.cellStack}>
          <span className={styles.seller}>{listing.seller?.name ?? "Unknown"}{listing.seller?.trustedSeller && <Badge tone="success" dot={false}>Trusted</Badge>}</span>
          {hold && <span className={ui.cellSecondary}>{hold}</span>}
        </div>;
      },
    },
    {
      key: "price", header: "Price", align: "right", render: listing => (
        <span className={ui.num}><strong>{listPricePrefix(listing)}{money(listing.price)}</strong>{listing.discount > 0 && listing.originalPrice !== undefined && <span className={ui.strike}>{money(listing.originalPrice)}</span>}</span>
      ),
    },
    {
      key: "state", header: "Status", render: listing => {
        const shown = listingState(listing);
        return <div className={styles.seller}><Badge tone={shown.tone}>{shown.label}</Badge>
          {listing.openReports > 0 && <Badge tone="danger" dot={false}>{listing.openReports} {listing.openReports === 1 ? "report" : "reports"}</Badge>}</div>;
      },
    },
    {
      key: "updated", header: state === "review" ? "Waiting since" : "Last changed",
      render: listing => <span className={ui.cellSecondary} title={date(listing.updatedAt, true)}>{relativeDate(listing.updatedAt)}</span>,
    },
    {
      key: "actions", header: "", align: "right", render: listing => (
        <button type="button" className={`${ui.button} ${state === "review" || state === "reported" ? ui.primary : ui.secondary} ${ui.small}`} onClick={() => setParam("review", listing._id)}>
          <SearchCheckIcon aria-hidden="true" /> Review<span className="sr-only"> {listing.name}</span>
        </button>
      ),
    },
  ];

  const pagination = listings.data?.pagination;
  const counts = summary.data?.counts;

  return (
    <>
      <PageHeader
        title="Vendors Products"
        description="Every seller's listings. Review new listings and content changes before they go live. GreenFarm's own products are on the Products page."
        count={counts ? `${number(counts.review)} waiting for review${counts.reported ? ` · ${number(counts.reported)} reported` : ""}` : undefined}
      />

      <Panel flush>
        <div style={{ padding: "12px 16px 0" }}>
          <Tabs label="Listing status" value={state} onChange={value => setParam("state", value)}
            tabs={TABS.map(tab => ({ ...tab, ...(counts && { count: counts[tab.value] }) }))} />
        </div>
        <Toolbar end={hasFilters ? <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setParams(state === "review" ? {} : { state })}>Clear filters</button> : undefined}>
          <SearchInput label="Search listings" placeholder="Search by product name" value={filters.q} onChange={value => setParam("q", value)} />
          <Select label="Seller" value={filters.vendor} onChange={value => setParam("vendor", value)}
            options={[{ value: "", label: "All sellers" }, ...(summary.data?.sellers ?? []).map(seller => ({ value: seller._id, label: seller.name }))]} />
          <Select label="Category" value={filters.category} onChange={value => setParam("category", value)}
            options={[{ value: "", label: "All categories" }, ...(categories.data?.categories ?? []).map(category => ({ value: category.slug, label: category.name }))]} />
        </Toolbar>
        <DataTable
          label="Seller listings"
          columns={columns}
          rows={rows}
          rowKey={listing => listing._id}
          loading={listings.loading}
          error={listings.error}
          onRetry={listings.reload}
          rowTone={listing => listing.moderationStatus === "removed" ? "danger" : undefined}
          empty={hasFilters
            ? { icon: StoreIcon, title: "No listings match these filters", text: "Try another seller, category or search, or clear the filters." }
            : { icon: state === "review" ? ShieldCheckIcon : state === "reported" ? FlagIcon : StoreIcon, title: EMPTY[state], text: state === "review" ? "New listings and content changes from sellers who aren't trusted appear here." : state === "reported" ? "Listings shoppers report appear here, most-reported first." : undefined }}
        />
        {pagination && <Pagination page={pagination.page} totalPages={pagination.totalPages} total={pagination.total} pageSize={pageSize} noun="listings" onChange={next => setParam("page", String(next))} />}
      </Panel>

      {reviewing && <ListingReview key={reviewing} id={reviewing} categoryName={categoryName} next={nextAfter(reviewing)}
        onOpen={id => setParam("review", id)} onChanged={afterDecision} onClose={() => setParam("review", "")} />}
    </>
  );
}
