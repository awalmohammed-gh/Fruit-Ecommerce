/**
 * Admin "Featured" page (/admin/marketplace/featured, Phase 10 step 4): choose and order the sellers shoppers see
 * first. Featured sellers lead the home page's vendor cards (the first four) and the top of the vendor directory (all
 * of them). Module: marketplace curation (platform side).
 * Featured products were removed on 2026-12-22: products are advertised only through paid boosts (Marketing → Boosts),
 * so shoppers see "Sponsored" only on products a seller paid for.
 *
 * State: `draft` (the ordered list being edited, in FeaturedEditor, reset whenever a saved version loads) and the
 * picker's search text. Hooks: useResource (the saved list; the picker's search), useAdminAuth (to know whether this
 * operator may use the page). API calls: featuredAdminApi.get / save; publicVendorsApi.list for the picker, which
 * searches the public storefront, so it only offers sellers shoppers can see.
 * Children: PageHeader, Panel, SearchInput, Thumb, Badge, and the shared Loading/Error/Empty states.
 * Loading, error and empty states: a loading state and an error with retry for the saved list, an empty message in
 * the list, and "searching", "no matches" and retry messages in the picker. A save that clashes with another admin's
 * (409) says so and offers to reload.
 *
 * Security: display only. The server checks marketplace:manage on every call, checks every seller again, refuses to
 * add one that isn't open, and records who saved. Nothing here can change a seller's business details.
 * Not reusable elsewhere; ItemRow and Picker are internal to this page.
 */
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowDownIcon, ArrowUpIcon, ExternalLinkIcon, PlusIcon, SparklesIcon, StoreIcon, XIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import Thumb from "../../components/admin/Thumb";
import Badge from "../../components/admin/Badge";
import { SearchInput } from "../../components/admin/Filters";
import { EmptyState, ErrorState, LoadingState } from "../../components/admin/States";
import { ApiError } from "../../frontApisRoute/client";
import { adminCan } from "../../frontApisRoute/auth";
import { featuredAdminApi, type FeaturedLists, type FeaturedSellerEntry } from "../../frontApisRoute/featured";
import { publicVendorsApi } from "../../frontApisRoute/vendors";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useResource } from "../../hooks/useResource";
import { date } from "./lib/format";
import { vendorPath } from "../../utils/links";
import ui from "../../components/admin/ui.module.css";
import styles from "./AdminFeatured.module.css";

interface Draft { sellers: FeaturedSellerEntry[] }

/** Moves the item at `index` one place up (-1) or down (+1). */
function moved<T>(list: T[], index: number, step: -1 | 1) {
  const next = [...list];
  [next[index], next[index + step]] = [next[index + step]!, next[index]!];
  return next;
}

/** One featured item: thumbnail, name, details, a "hidden" badge when shoppers can't see it, and order controls. */
function ItemRow({ index, total, image, name, details, live, hiddenText, href, onMove, onRemove }: {
  index: number; total: number; image: string; name: string; details: ReactNode; live: boolean; hiddenText: string;
  href: string; onMove: (step: -1 | 1) => void; onRemove: () => void;
}) {
  return (
    <li className={styles.row}>
      <span className={styles.position} aria-hidden="true">{index + 1}</span>
      <Thumb src={image} size={44} />
      <div className={styles.main}>
        <span className={styles.name}>{name}</span>
        <span className={styles.meta}>{details}</span>
        {!live && <span className={styles.hidden}><Badge tone="warning">Hidden from shoppers</Badge> {hiddenText}</span>}
      </div>
      <div className={styles.controls}>
        <a href={href} target="_blank" rel="noreferrer" className={`${ui.button} ${ui.ghost} ${ui.small}`} aria-label={`Open ${name} in the store`}>
          <ExternalLinkIcon aria-hidden="true" />
        </a>
        <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} disabled={index === 0} onClick={() => onMove(-1)} aria-label={`Move ${name} up`}>
          <ArrowUpIcon aria-hidden="true" />
        </button>
        <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} disabled={index === total - 1} onClick={() => onMove(1)} aria-label={`Move ${name} down`}>
          <ArrowDownIcon aria-hidden="true" />
        </button>
        <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={onRemove} aria-label={`Remove ${name} from featured`}>
          <XIcon aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

/** A search over the public storefront, listing matches with an Add button. */
function Picker<T>({ label, placeholder, search, load, keyOf, render, chosen, full, limit, onAdd }: {
  label: string; placeholder: string; search: string; load: (q: string) => Promise<T[]>; keyOf: (item: T) => string;
  render: (item: T) => { image: string; name: string; details: ReactNode }; chosen: Set<string>; full: boolean; limit: number;
  onAdd: (item: T) => void;
}) {
  const [q, setQ] = useState("");
  const results = useResource(q ? `featured-picker:${search}:${q}` : null, () => load(q));
  return (
    <div className={styles.picker}>
      <SearchInput value={q} onChange={setQ} placeholder={placeholder} label={label} />
      {full && <p className={ui.hint}>The list is full ({limit}). Remove one to add another.</p>}
      {!q ? null : results.error && !results.data ? (
        <p className={styles.status} role="alert">{results.error} <button type="button" className={styles.retry} onClick={results.reload}>Try again</button></p>
      ) : results.loading || !results.data ? (
        <p className={styles.status} role="status">Searching…</p>
      ) : results.data.length === 0 ? (
        <p className={styles.status}>Nothing in the store matches “{q}”.</p>
      ) : (
        <ul className={styles.results} aria-label={`${label} results`}>
          {results.data.map((item) => {
            const { image, name, details } = render(item);
            const added = chosen.has(keyOf(item));
            return (
              <li key={keyOf(item)} className={styles.row}>
                <Thumb src={image} size={36} />
                <div className={styles.main}>
                  <span className={styles.name}>{name}</span>
                  <span className={styles.meta}>{details}</span>
                </div>
                <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={added || full} onClick={() => onAdd(item)}
                  aria-label={added ? `${name} is already featured` : `Feature ${name}`}>
                  {added ? "Added" : <><PlusIcon aria-hidden="true" /> Add</>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The list, editable, with one Save. Keyed by the saved version, so a fresh load starts a fresh draft. */
function FeaturedEditor({ saved, onSaved, onStale }: { saved: FeaturedLists; onSaved: (lists: FeaturedLists) => void; onStale: () => void }) {
  const [draft, setDraft] = useState<Draft>({ sellers: saved.sellers });
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const ids = (list: { slug: string }[]) => list.map((item) => item.slug).join(",");
  const changed = ids(draft.sellers) !== ids(saved.sellers);
  const { limits } = saved;
  const sellerSlugs = new Set(draft.sellers.map((item) => item.slug));

  const save = async () => {
    setSaving(true);
    try {
      const result = await featuredAdminApi.save({ sellers: draft.sellers.map((item) => item.slug), updatedAt: saved.updatedAt });
      toast.success(result.message);
      onSaved(result);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) setStale(true);
      toast.error(errorMessage(failure, "We couldn't save the featured sellers"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Panel title={`Featured sellers (${draft.sellers.length} of ${limits.sellers})`} icon={StoreIcon}
        description="The first four lead the home page's vendor cards; all of them appear at the top of the vendor directory.">
        {draft.sellers.length ? (
          <ol className={styles.list}>
            {draft.sellers.map((item, index) => (
              <ItemRow key={item.slug} index={index} total={draft.sellers.length} image={item.logo} name={item.name} live={item.live}
                details={index < 4 ? "Home page and vendor directory" : "Vendor directory"}
                hiddenText="The seller isn't open in the store right now, so shoppers don't see it. It comes back when the seller reopens."
                href={vendorPath(item.slug)}
                onMove={(step) => setDraft({ ...draft, sellers: moved(draft.sellers, index, step) })}
                onRemove={() => setDraft({ ...draft, sellers: draft.sellers.filter((entry) => entry.slug !== item.slug) })} />
            ))}
          </ol>
        ) : <EmptyState icon={StoreIcon} title="No featured sellers" text="Search below to add sellers from the vendor directory." />}
        <Picker label="Search sellers to feature" placeholder="Search sellers by name…" search="sellers"
          load={async (q) => (await publicVendorsApi.list({ q, limit: 8 })).vendors}
          keyOf={(vendor) => vendor.slug} chosen={sellerSlugs} full={draft.sellers.length >= limits.sellers} limit={limits.sellers}
          render={(vendor) => ({ image: vendor.logo ?? "", name: vendor.name, details: vendor.official ? "GreenFarm's own store" : vendor.location || "Seller" })}
          onAdd={(vendor) => setDraft({ ...draft, sellers: [...draft.sellers, { slug: vendor.slug, name: vendor.name, logo: vendor.logo ?? "", live: true }] })} />
      </Panel>

      <div className={styles.footer}>
        <p className={styles.saved}>
          {saved.updatedAt ? <>Last saved by {saved.updatedBy || "an admin"} on {date(saved.updatedAt, true)}.</> : "Nothing has been featured yet."}
          {" "}Featuring never changes a seller's details.
        </p>
        {stale ? (
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onStale}>Reload the latest lists</button>
        ) : (
          <button type="button" className={`${ui.button} ${ui.ghost}`} disabled={!changed || saving}
            onClick={() => setDraft({ sellers: saved.sellers })}>Discard changes</button>
        )}
        <button type="button" className={`${ui.button} ${ui.primary}`} disabled={!changed || saving || stale} onClick={save}>
          {saving ? "Saving…" : "Save featured sellers"}
        </button>
      </div>
    </>
  );
}

export default function AdminFeatured() {
  const { admin } = useAdminAuth();
  const allowed = adminCan(admin, "marketplace:manage");
  const lists = useResource(allowed ? "admin-featured" : null, featuredAdminApi.get);

  return (
    <div className={styles.page}>
      <PageHeader title="Featured sellers" description="Choose the sellers shoppers see first on the home page and the vendor directory." />
      {allowed && <p className={ui.hint} style={{ marginTop: 0 }}>Products are no longer featured here: sellers pay to show a product in Sponsored Products, under <Link to="/admin/marketplace/boosts">Boosts</Link>.</p>}
      {!allowed ? (
        <EmptyState icon={SparklesIcon} title="You can't manage featured items" text="This needs the marketplace permission. Ask a super admin if you need it." />
      ) : lists.error && !lists.data ? (
        <ErrorState message={lists.error} onRetry={lists.reload} />
      ) : !lists.data ? (
        <LoadingState label="Loading the featured sellers" />
      ) : (
        <FeaturedEditor key={lists.data.updatedAt ?? "new"} saved={lists.data} onSaved={(next) => lists.update(() => next)} onStale={lists.reload} />
      )}
    </div>
  );
}
