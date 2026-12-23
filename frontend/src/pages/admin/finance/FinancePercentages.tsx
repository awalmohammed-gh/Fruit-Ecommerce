/**
 * GreenFarm's percentages (/admin/finance/percentages). Module: admin, finance.
 * The most exact one counts: a size's own (a 25kg bag), then the product's, then its category's, then the normal one.
 * An empty percentage means "use the more general one"; 0 means GreenFarm takes nothing there.
 * Once percentages count, an increase starts after the notice sellers were promised; the server decides and says when.
 *
 * Props: none. State: the tab, search, page and the open dialog. Only the Super Admin may change a percentage; the
 * server checks that, records every change and works out the amounts when an order is placed. Orders keep theirs.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { PackageIcon, PencilIcon, PercentIcon } from "lucide-react";
import PageHeader from "../../../components/admin/PageHeader";
import Panel from "../../../components/admin/Panel";
import DataTable, { type Column } from "../../../components/admin/DataTable";
import Badge from "../../../components/admin/Badge";
import FormDialog, { NumberField } from "../../../components/admin/FormDialog";
import Pagination from "../../../components/admin/Pagination";
import Thumb from "../../../components/admin/Thumb";
import { SearchInput, Segmented, Tabs, Toolbar } from "../../../components/admin/Filters";
import { ErrorState, LoadingState, Notice } from "../../../components/admin/States";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { financeApi, type CategoryRate, type ProductRate, type Rate, type Rates, type RateSource } from "../../../frontApisRoute/finance";
import { useResource } from "../../../hooks/useResource";
import { useSubmit } from "../../../hooks/useSubmit";
import { percentText, readPercent, split } from "../../../utils/commission";
import { date, money } from "../lib/format";
import ChangeHistory from "./ChangeHistory";
import ui from "../../../components/admin/ui.module.css";
import styles from "../pages.module.css";

const FROM: Record<RateSource, string> = { size: "its own", product: "the product's", category: "the category's", normal: "the normal one", none: "none set" };
const rateText = (rate: number | null) => (rate === null ? "none of its own" : percentText(rate));
const describe = (entry: Rate["history"][number]) => `${rateText(entry.rate)}${entry.sizes.length ? `, ${entry.sizes.length} sizes with their own` : ""}${entry.from ? `, from ${date(entry.from)}` : ""}`;
/** "From 28 December: 12%" for an increase sellers were told about. */
const plannedText = ({ from, rate, sizes }: NonNullable<Rate["next"]>) => `From ${date(from)}: ${rateText(rate)}${sizes.length ? `, ${sizes.length} sizes with their own` : ""}`;
/** In a dialog: when a change would count, and the increase already on its way. */
const Timing = ({ raisesFrom, next }: { raisesFrom: string | null; next: Rate["next"] }) => (next || raisesFrom) && <Notice tone="info">
  {next && <>{plannedText(next)}. Sellers were told. Saving something else here replaces it. </>}
  {raisesFrom && <>An increase starts on {date(raisesFrom)}, because sellers were promised 7 days' notice. A decrease counts at once.</>}
</Notice>;
const example = (rate: number) => { const { commission, receive } = split(100, rate); return `On goods of ${money(100)}, GreenFarm keeps ${money(commission)} and the seller gets ${money(receive)}.`; };

/** One percentage: the normal one, or a category's. `general` is what counts when it is left empty. */
function RateDialog({ title, path, rate, general, max, raisesFrom, onClose, onSaved }: { title: string; path: string; rate: Rate; general: number | null; max: number; raisesFrom: string | null; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(rate.rate === null ? "" : String(rate.rate));
  const { busy, error, submit } = useSubmit("Unable to save this percentage");
  const typed = readPercent(text, max), empty = !text.trim();
  const counts = typed ?? general ?? 0;
  return (
    <FormDialog title={title} description="GreenFarm's part of the price sellers set. The customer's price doesn't change." submitLabel="Save percentage" busy={busy} error={error} disabled={!empty && typed === null} onClose={onClose}
      onSubmit={() => { void submit(() => financeApi.saveRate(path, { rate: empty ? null : typed, version: rate.version }), onSaved); }}>
      <NumberField label="Percentage" unit="%" value={text} onChange={setText} autoFocus disabled={busy} invalid={!empty && typed === null} placeholder={general === null ? "Not set" : `${general} (the normal one)`}
        hint={!empty && typed === null ? `From 0 to ${max}, with up to two decimals.` : <>{example(counts)} {empty ? (general === null ? "Empty: GreenFarm keeps nothing." : "Empty: the normal percentage counts.") : typed === 0 ? "0 means GreenFarm takes nothing here." : ""}</>} />
      <Timing raisesFrom={raisesFrom} next={rate.next} />
      <ChangeHistory by={rate.updatedBy} at={rate.updatedAt} history={rate.history} describe={describe} />
    </FormDialog>
  );
}

/** A product's percentage, and one for each size it is sold in. */
function ProductDialog({ product, rates, onClose, onSaved }: { product: ProductRate; rates: Rates; onClose: () => void; onSaved: () => void }) {
  const [whole, setWhole] = useState(product.rate === null ? "" : String(product.rate));
  const [own, setOwn] = useState<Record<string, string>>(() => Object.fromEntries(product.sizes.map((size) => [size._id, size.own === null ? "" : String(size.own)])));
  const { busy, error, submit } = useSubmit("Unable to save these percentages");
  const category = rates.categories.find((entry) => entry.slug === product.category);
  const general = category?.rate ?? rates.normal.rate ?? 0;
  const wrong = (text: string) => !!text.trim() && readPercent(text, rates.max) === null;
  const forProduct = whole.trim() ? readPercent(whole, rates.max) ?? general : general;
  const save = () => submit(() => financeApi.saveRate(`product/${product._id}`, {
    rate: whole.trim() ? readPercent(whole, rates.max) : null,
    sizes: product.sizes.flatMap((size) => { const rate = readPercent(own[size._id] ?? "", rates.max); return rate === null ? [] : [{ variant: size._id, rate }]; }),
    version: product.version,
  }), onSaved);
  return (
    <FormDialog wide title={product.name} description={`Sold by ${product.seller}. Leave a box empty to use the more general percentage; 0 means GreenFarm takes nothing.`} submitLabel="Save percentages" busy={busy} error={error}
      disabled={wrong(whole) || Object.values(own).some(wrong)} onClose={onClose} onSubmit={() => { void save(); }}>
      <NumberField label="The whole product" unit="%" value={whole} onChange={setWhole} disabled={busy} invalid={wrong(whole)} placeholder={`${general} (${category?.rate != null ? "from the category" : "the normal one"})`} hint={wrong(whole) ? `From 0 to ${rates.max}.` : "For every size below without its own percentage."} />
      {product.sizes.map((size) => {
        const text = own[size._id] ?? "";
        const rate = readPercent(text, rates.max) ?? forProduct, { commission, receive } = split(size.price, rate);
        return <NumberField key={size._id} label={`${size.label} · ${money(size.price)}`} unit="%" value={text} onChange={(value) => setOwn((current) => ({ ...current, [size._id]: value }))} disabled={busy} invalid={wrong(text)} placeholder={`${forProduct} (same as above)`}
          hint={wrong(text) ? `From 0 to ${rates.max}.` : `GreenFarm keeps ${money(commission)}, the seller gets ${money(receive)}.`} />;
      })}
      <Timing raisesFrom={rates.raisesFrom} next={product.next} />
      <ChangeHistory by={product.updatedBy} at={product.updatedAt} history={product.history} describe={describe} />
    </FormDialog>
  );
}

function Products({ rates, canWrite }: { rates: Rates; canWrite: boolean }) {
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState<"all" | "own">("all");
  const [page, setPage] = useState(1);
  const list = useResource(`admin-rates-products:${shown}:${page}:${search}`, () => financeApi.products({ search, own: shown === "own", page }));
  const [editing, setEditing] = useState<ProductRate | null>(null);
  const columns: Column<ProductRate>[] = [
    { key: "product", header: "Product", primary: true, render: (product) => <div className={ui.productCell}><Thumb src={product.image} /><div className={ui.cellStack}><span className={ui.cellPrimary}>{product.name}</span><span className={ui.cellSecondary}>{product.seller}</span></div></div> },
    { key: "sizes", header: "Sizes", render: (product) => <div className={ui.cellStack}>{product.sizes.map((size) => <span key={size._id}>{size.label} · <span className={ui.num}>{money(size.price)}</span>: <strong className={ui.num}>{percentText(size.now.rate)}</strong> <span className={ui.cellSecondary}>({FROM[size.now.from]})</span></span>)}{product.next && <span className={ui.cellSecondary}>{plannedText(product.next)}</span>}</div> },
    ...(canWrite ? [{ key: "actions", header: "", align: "right" as const, render: (product: ProductRate) => <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => setEditing(product)} aria-label={`Change the percentage of ${product.name}`}><PencilIcon aria-hidden="true" /> Change</button> }] : []),
  ];
  return (
    <>
      <Toolbar end={<Segmented label="Products shown" value={shown} onChange={(value) => { setShown(value); setPage(1); }} options={[{ value: "all", label: "All products" }, { value: "own", label: "With their own" }]} />}>
        <SearchInput value={search} onChange={(value) => { setSearch(value); setPage(1); }} placeholder="Search sellers' products" label="Search sellers' products" />
      </Toolbar>
      <DataTable label="Percentages by product" columns={columns} rows={list.data?.products ?? null} rowKey={(product) => product._id} loading={list.loading} error={list.error} onRetry={list.reload}
        empty={{ icon: PackageIcon, title: shown === "own" ? "No product has its own percentage" : "No products found", text: "GreenFarm's own products aren't listed: their whole price is already GreenFarm's." }} />
      {list.data && <Pagination page={list.data.pagination.page} totalPages={list.data.pagination.totalPages} total={list.data.pagination.total} pageSize={list.data.pagination.limit} noun="products" onChange={setPage} />}
      {editing && <ProductDialog product={editing} rates={rates} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
    </>
  );
}

export default function FinancePercentages() {
  const { admin } = useAdminAuth();
  const canWrite = admin?.platformRole === "super-admin";
  const { data, error, reload } = useResource("admin-rates", financeApi.rates);
  const [tab, setTab] = useState<"categories" | "products">("categories");
  const [editing, setEditing] = useState<{ title: string; path: string; rate: Rate; general: number | null } | null>(null);
  const columns: Column<CategoryRate>[] = [
    { key: "name", header: "Category", primary: true, render: (category) => <span className={styles.badgeRow}><span className={ui.cellPrimary}>{category.name}</span>{!category.isActive && <Badge tone="neutral">Hidden</Badge>}</span> },
    { key: "rate", header: "GreenFarm keeps", align: "right", render: (category) => <div className={ui.cellStack}>{category.rate === null ? <span className={ui.cellSecondary}>{percentText(data?.normal.rate ?? 0)} (the normal one)</span> : <strong className={ui.num}>{percentText(category.rate)}</strong>}{category.next && <span className={ui.cellSecondary}>{plannedText(category.next)}</span>}</div> },
    ...(canWrite ? [{ key: "actions", header: "", align: "right" as const, render: (category: CategoryRate) => <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} aria-label={`Change the percentage of ${category.name}`}
      onClick={() => setEditing({ title: category.name, path: `category/${category.slug}`, rate: category, general: data?.normal.rate ?? 0 })}><PencilIcon aria-hidden="true" /> Change</button> }] : []),
  ];
  return (
    <>
      <PageHeader title="Percentages" description="What GreenFarm keeps from sellers' prices: one for everything, one for a category, or one for a product and each of its sizes." />
      {!canWrite && <Notice tone="info">You can look at the percentages. Only the Super Admin can change them.</Notice>}
      {data && !data.on && <Notice tone="info">{data.startsAt ? `These count for orders from ${date(data.startsAt)}.` : "These don't count yet. Sellers receive their full price until you choose a first day."} <Link className={styles.textLink} to="/admin/finance/settings">Tax & money settings</Link></Notice>}
      {!data ? error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading the percentages" /> : <>
        <Panel icon={PercentIcon} title="The normal percentage" description="For every seller's product that has nothing more exact below."
          actions={canWrite && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setEditing({ title: "The normal percentage", path: "normal", rate: data.normal, general: null })}><PencilIcon aria-hidden="true" /> Change</button>}>
          <p className={ui.statValue} style={{ margin: 0 }}>{data.normal.rate === null ? "Not set" : percentText(data.normal.rate)}</p>
          <p className={ui.hint} style={{ margin: "4px 0 0" }}>{data.normal.rate === null ? "GreenFarm keeps nothing unless a category or product says so." : example(data.normal.rate)}</p>
          {data.normal.next && <p className={ui.hint} style={{ margin: "4px 0 0" }}>{plannedText(data.normal.next)}.</p>}
        </Panel>
        <Panel flush>
          <Tabs label="More exact percentages" value={tab} onChange={setTab} tabs={[{ value: "categories", label: "By category", count: data.categories.filter((category) => category.rate !== null).length }, { value: "products", label: "By product and size" }]} />
          {tab === "categories" ? <DataTable label="Percentages by category" columns={columns} rows={data.categories} rowKey={(category) => category.slug} empty={{ title: "No categories yet" }} /> : <Products rates={data} canWrite={canWrite} />}
        </Panel>
      </>}
      {editing && <RateDialog key={editing.path} {...editing} max={data?.max ?? 50} raisesFrom={data?.raisesFrom ?? null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}
