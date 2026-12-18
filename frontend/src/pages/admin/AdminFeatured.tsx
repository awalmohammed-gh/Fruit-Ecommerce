/**
 * Admin "Featured" page (/admin/marketplace/featured, Phase 10 step 4): choose and order the products and sellers
 * shoppers see first. Featured products appear on the home page; featured sellers lead the home page's vendor cards
 * (the first four) and the top of the vendor directory (all of them). Module: marketplace curation (platform side).
 *
 * State: `draft` (the two ordered lists being edited, in FeaturedEditor, reset whenever a saved version loads) and
 * each picker's search text. Hooks: useResource (the saved lists; each picker's search), useAdminAuth (to know whether
 * this operator may use the page). API calls: featuredAdminApi.get / save; productsApi.list and publicVendorsApi.list
 * for the pickers. The pickers search the public storefront, so they only ever offer items shoppers can see.
 * Children: PageHeader, Panel, SearchInput, Thumb, Badge, and the shared Loading/Error/Empty states.
 * Loading, error and empty states: a loading state and an error with retry for the saved lists, an empty message in
 * each list, and "searching", "no matches" and retry messages in each picker. A save that clashes with another
 * admin's (409) says so and offers to reload.
 *
 * Security: display only. The server checks marketplace:manage on every call, checks every product and seller
 * again, refuses to add anything that isn't public, and records who saved. Nothing here can change a product, a
 * price or a seller's business details: featuring only stores which items to show, and in what order.
 * Not reusable elsewhere; ItemRow, ProductPicker and SellerPicker are internal to this page.
 */
import { useState, type ReactNode } from "react";
import { ArrowDownIcon, ArrowUpIcon, ExternalLinkIcon, PackageIcon, PlusIcon, SparklesIcon, StoreIcon, XIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import Thumb from "../../components/admin/Thumb";
import Badge from "../../components/admin/Badge";
import { SearchInput } from "../../components/admin/Filters";
import { EmptyState, ErrorState, LoadingState } from "../../components/admin/States";
import { ApiError } from "../../frontApisRoute/client";
import { adminCan } from "../../frontApisRoute/auth";
import { featuredAdminApi, type FeaturedLists, type FeaturedProductEntry, type FeaturedSellerEntry } from "../../frontApisRoute/featured";
import { productsApi } from "../../frontApisRoute/products";
import { publicVendorsApi } from "../../frontApisRoute/vendors";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useResource } from "../../hooks/useResource";
import { date, money } from "./lib/format";
import { productPath, vendorPath } from "../../utils/links";
import ui from "../../components/admin/ui.module.css";
import styles from "./AdminFeatured.module.css";

interface Draft { products: FeaturedProductEntry[]; sellers: FeaturedSellerEntry[] }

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

/** Both lists, editable, with one Save. Keyed by the saved version, so a fresh load starts a fresh draft. */
function FeaturedEditor({ saved, onSaved, onStale }: { saved: FeaturedLists; onSaved: (lists: FeaturedLists) => void; onStale: () => void }) {
  const [draft, setDraft] = useState<Draft>({ products: saved.products, sellers: saved.sellers });
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const ids = (list: { _id?: string; slug: string }[]) => list.map((item) => item._id ?? item.slug).join(",");
  const changed = ids(draft.products) !== ids(saved.products) || ids(draft.sellers) !== ids(saved.sellers);
  const { limits } = saved;
  const productIds = new Set(draft.products.map((item) => item._id));
  const sellerSlugs = new Set(draft.sellers.map((item) => item.slug));

  const save = async () => {
    setSaving(true);
    try {
      const result = await featuredAdminApi.save({
        products: draft.products.map((item) => item._id), sellers: draft.sellers.map((item) => item.slug), updatedAt: saved.updatedAt,
      });
      toast.success(result.message);
      onSaved(result);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) setStale(true);
      toast.error(errorMessage(failure, "We couldn't save the featured lists"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Panel title={`Featured products (${draft.products.length} of ${limits.products})`} icon={PackageIcon}
        description="Shown on the home page under the categories, in this order; six fill one row on a desktop. The shelf is hidden when the list is empty.">
        {draft.products.length ? (
          <ol className={styles.list}>
            {draft.products.map((item, index) => (
              <ItemRow key={item._id} index={index} total={draft.products.length} image={item.image} name={item.name} live={item.live}
                details={<>{item.seller?.name ?? "Unknown seller"} · {money(item.price)}</>}
                hiddenText="It isn't live in the store right now, so shoppers don't see it. It comes back if it goes live again."
                href={productPath(item)}
                onMove={(step) => setDraft({ ...draft, products: moved(draft.products, index, step) })}
                onRemove={() => setDraft({ ...draft, products: draft.products.filter((entry) => entry._id !== item._id) })} />
            ))}
          </ol>
        ) : <EmptyState icon={PackageIcon} title="No featured products" text="Search below to add products from the store." />}
        <Picker label="Search products to feature" placeholder="Search the store's products…" search="products"
          load={async (q) => (await productsApi.list({ q, limit: 8, view: "card" })).products}
          keyOf={(product) => product._id} chosen={productIds} full={draft.products.length >= limits.products} limit={limits.products}
          render={(product) => ({ image: product.image, name: product.name, details: <>{product.seller?.name ?? "GreenFarm"} · {money(product.price)}</> })}
          onAdd={(product) => setDraft({ ...draft, products: [...draft.products, {
            _id: product._id, name: product.name, slug: product.slug ?? "", image: product.image, price: product.price,
            seller: product.seller ? { name: product.seller.name, slug: product.seller.slug } : null, live: true,
          }] })} />
      </Panel>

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
          {" "}Featuring never changes a product, its price or a seller's details.
        </p>
        {stale ? (
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onStale}>Reload the latest lists</button>
        ) : (
          <button type="button" className={`${ui.button} ${ui.ghost}`} disabled={!changed || saving}
            onClick={() => setDraft({ products: saved.products, sellers: saved.sellers })}>Discard changes</button>
        )}
        <button type="button" className={`${ui.button} ${ui.primary}`} disabled={!changed || saving || stale} onClick={save}>
          {saving ? "Saving…" : "Save featured lists"}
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
      <PageHeader title="Featured" description="Choose the products and sellers shoppers see first on the home page and the vendor directory." />
      {!allowed ? (
        <EmptyState icon={SparklesIcon} title="You can't manage featured items" text="This needs the marketplace permission. Ask a super admin if you need it." />
      ) : lists.error && !lists.data ? (
        <ErrorState message={lists.error} onRetry={lists.reload} />
      ) : !lists.data ? (
        <LoadingState label="Loading the featured lists" />
      ) : (
        <FeaturedEditor key={lists.data.updatedAt ?? "new"} saved={lists.data} onSaved={(next) => lists.update(() => next)} onStale={lists.reload} />
      )}
    </div>
  );
}
