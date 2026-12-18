/**
 * Admin "Moderation Log" page (/admin/marketplace/moderation-log, Phase 10 step 6): every decision GreenFarm's team
 * made about independent sellers, their listings, shopper reports and marketplace promotions, newest first, with
 * who made it, when and the stated reason. Module: marketplace moderation (platform side). Read-only.
 *
 * State: the kind tab and the seller filter live in the URL (?kind=, ?seller=), so a filtered view can be shared or
 * reloaded; in LogList, the older pages loaded with "Show older" and that request's error. Hooks: useSearchParams,
 * useResource (the first page), useAdminAuth (whether this operator may read the log). API calls:
 * moderationLogApi.page. Children: PageHeader, Panel, Tabs, Badge and the shared Loading/Error/Empty states.
 * Loading, error and empty states: a loading state and an error with retry for the first page, an inline retry for
 * older pages, and an empty message for no decisions (or none for this filter). An unknown seller address says so.
 *
 * Security: display only. The server checks activity:read on every request and returns no shopper identity, private
 * documents or credentials. Choosing a seller filters by its public address. Not reusable elsewhere.
 */
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ExternalLinkIcon, ScrollTextIcon, XIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import Badge, { type Tone } from "../../components/admin/Badge";
import { Tabs } from "../../components/admin/Filters";
import { EmptyState, ErrorState, LoadingState } from "../../components/admin/States";
import { adminCan } from "../../frontApisRoute/auth";
import { errorMessage } from "../../components/toast/toast";
import { moderationLogApi, type ModerationEntry, type ModerationKind, type ModerationPage } from "../../frontApisRoute/moderationLog";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useResource } from "../../hooks/useResource";
import { KIND_LABEL, entryDetail, entryTitle } from "./lib/moderationLog";
import { date } from "./lib/format";
import { productPath, vendorPath } from "../../utils/links";
import ui from "../../components/admin/ui.module.css";
import styles from "./AdminModerationLog.module.css";

type KindTab = ModerationKind | "all";
const TABS: { value: KindTab; label: string }[] = [
  { value: "all", label: "All" },
  { value: "seller", label: "Sellers" },
  { value: "listing", label: "Listings" },
  { value: "report", label: "Reports" },
  { value: "promotion", label: "Promotions" },
];
const TONE: Record<ModerationKind, Tone> = { seller: "info", listing: "warning", report: "neutral", promotion: "deal" };

/** One decision: kind, what happened and the reason, the seller and listing or campaign it concerns, who and when. */
function EntryRow({ entry, onSeller }: { entry: ModerationEntry; onSeller: (slug: string) => void }) {
  const detail = entryDetail(entry);
  return (
    <li className={styles.entry}>
      <div className={styles.kind}><Badge tone={TONE[entry.kind]} dot={false}>{KIND_LABEL[entry.kind]}</Badge></div>
      <div className={styles.main}>
        <p className={styles.title}>{entryTitle(entry)}</p>
        <p className={styles.subjects}>
          {entry.seller && (
            <button type="button" className={styles.link} onClick={() => onSeller(entry.seller!.slug)} title={`Show only ${entry.seller.name}`}>
              {entry.seller.name}
            </button>
          )}
          {entry.seller === null && <span>Unknown seller</span>}
          {entry.product && (
            <a href={productPath(entry.product)} target="_blank" rel="noreferrer" className={styles.external}>
              {entry.product.name} <ExternalLinkIcon aria-hidden="true" />
            </a>
          )}
          {entry.product === null && <span>A deleted listing</span>}
          {entry.campaign && (
            <Link to={`/admin/marketplace/promotions?campaign=${entry.campaign._id}`} className={styles.external}>{entry.campaign.name}</Link>
          )}
        </p>
        {detail && <p className={styles.detail}>{detail}</p>}
      </div>
      <div className={styles.meta}>
        <span>{entry.actor}</span>
        <time dateTime={entry.at}>{date(entry.at, true)}</time>
      </div>
    </li>
  );
}

/** The first page and any older pages, for one filter. Keyed by the filter, so changing it starts over. */
function LogList({ kind, seller, onSeller }: { kind: KindTab; seller: string; onSeller: (slug: string) => void }) {
  const query = { kind: kind === "all" ? "" as const : kind, seller };
  const first = useResource(`moderation-log:${kind}:${seller}`, () => moderationLogApi.page(query));
  const [older, setOlder] = useState<ModerationPage[]>([]);
  const [loading, setLoading] = useState(false);
  const [olderError, setOlderError] = useState("");

  if (first.errorStatus === 404) {
    return <EmptyState icon={ScrollTextIcon} title="Seller not found" text="No seller uses that address. Clear the filter to see every decision." />;
  }
  if (first.error && !first.data) return <ErrorState message={first.error} onRetry={first.reload} />;
  if (!first.data) return <LoadingState label="Loading the moderation log" />;

  const pages = [first.data, ...older];
  const entries = pages.flatMap((page) => page.entries);
  const next = pages[pages.length - 1]!.nextBefore;
  const loadOlder = async () => {
    if (!next) return;
    setLoading(true);
    setOlderError("");
    try {
      const page = await moderationLogApi.page({ ...query, before: next });
      setOlder((current) => [...current, page]);
    } catch (failure) {
      setOlderError(errorMessage(failure, "We couldn't load older decisions"));
    } finally {
      setLoading(false);
    }
  };

  if (!entries.length) {
    return (
      <Panel>
        <EmptyState icon={ScrollTextIcon} title="No decisions yet"
          text={seller || kind !== "all" ? "Nothing matches this filter yet." : "Seller, listing, report and promotion decisions will appear here as the team makes them."} />
      </Panel>
    );
  }
  return (
    <Panel flush>
      <ol className={styles.list} aria-label="Decisions, newest first">
        {entries.map((entry) => <EntryRow key={entry.key} entry={entry} onSeller={onSeller} />)}
      </ol>
      <div className={styles.footer}>
        {olderError && <span className={styles.error} role="alert">{olderError}</span>}
        {next ? (
          <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={loading} onClick={loadOlder}>
            {loading ? "Loading…" : olderError ? "Try again" : "Show older decisions"}
          </button>
        ) : <span className={styles.end}>That's everything{seller ? " for this seller" : ""}.</span>}
      </div>
    </Panel>
  );
}

export default function AdminModerationLog() {
  const { admin } = useAdminAuth();
  const allowed = adminCan(admin, "activity:read");
  const [params, setParams] = useSearchParams();
  const requested = params.get("kind");
  const kind: KindTab = TABS.some((tab) => tab.value === requested) ? requested as KindTab : "all";
  const seller = params.get("seller") ?? "";
  const show = (next: { kind?: KindTab; seller?: string }) => {
    const nextKind = next.kind ?? kind;
    const nextSeller = next.seller ?? seller;
    setParams({ ...(nextKind !== "all" && { kind: nextKind }), ...(nextSeller && { seller: nextSeller }) });
  };

  return (
    <div className={styles.page}>
      <PageHeader title="Moderation Log"
        description="Every decision about sellers, listings, shopper reports and promotions: who made it, when and why." />
      {!allowed ? (
        <EmptyState icon={ScrollTextIcon} title="You can't read the moderation log" text="This needs the activity permission. Ask a super admin if you need it." />
      ) : (
        <>
          <div className={styles.toolbar}>
            <Tabs label="Kind of decision" value={kind} onChange={(value) => show({ kind: value })} tabs={TABS} />
            {seller && (
              <span className={styles.chip}>
                Seller: <a href={vendorPath(seller)} target="_blank" rel="noreferrer">{seller}</a>
                <button type="button" onClick={() => show({ seller: "" })} aria-label="Show every seller"><XIcon aria-hidden="true" /></button>
              </span>
            )}
          </div>
          <LogList key={`${kind}:${seller}`} kind={kind} seller={seller} onSeller={(slug) => show({ seller: slug })} />
          <p className={styles.note}>
            Decisions come from the records each action already keeps, so the log can't be edited. Each campaign also shows
            its own history on the <Link to="/admin/marketplace/promotions">Promotions</Link> page, and the Featured page
            shows who saved its lists last.
          </p>
        </>
      )}
    </div>
  );
}
