/**
 * The Products and Variants & units tabs: sellers' products with their own rule and what counts for each size today.
 * Module: admin, finance. Props: rates, sizes (a row for each size instead of each product), canWrite, onSaved.
 * It opens on the products that have a rule when there are any.
 * API: financeApi.products (finance:read). GreenFarm's own products aren't listed: their whole price is already its own.
 */
import { useState } from "react";
import { PackageIcon } from "lucide-react";
import DataTable, { type Column } from "../../../../components/admin/DataTable";
import { SearchInput, Segmented, Toolbar } from "../../../../components/admin/Filters";
import Pagination from "../../../../components/admin/Pagination";
import Thumb from "../../../../components/admin/Thumb";
import { financeApi, type ProductRate, type Rates } from "../../../../frontApisRoute/finance";
import { useResource } from "../../../../hooks/useResource";
import { percentText } from "../../../../utils/commission";
import { money } from "../../lib/format";
import HistoryDialog from "./HistoryDialog";
import RuleActions from "./RuleActions";
import RuleDialog from "./RuleDialog";
import RuleSummary from "./RuleSummary";
import { hasRule, sourceText } from "./ruleText";
import { productTarget, type RuleTarget } from "./ruleTargets";
import ui from "../../../../components/admin/ui.module.css";

type Size = ProductRate["sizes"][number];
/** A rule of its own today, or in a change already planned. */
const sizeHasRule = (product: ProductRate, size: Size) => hasRule({ rate: size.own, bands: size.bands }) || !!product.next?.sizes.some((entry) => entry.variant === size._id);
interface Row { key: string; product: ProductRate; size?: Size }
const Counts = ({ size, named }: { size: Size; named: boolean }) => <div className={ui.cellStack}><span>{named && `${size.label} · `}<span className={ui.num}>{money(size.price)}</span>: <strong className={ui.num}>{percentText(size.now.rate)}</strong></span><span className={ui.cellSecondary}>{sourceText(size.now)}</span></div>;

export default function ProductRules({ rates, sizes, canWrite, onSaved }: { rates: Rates; sizes: boolean; canWrite: boolean; onSaved: () => void }) {
  const [search, setSearch] = useState("");
  const kind = sizes ? "sizes" : "products";
  const [shown, setShown] = useState<"all" | "own">(rates.own[kind] ? "own" : "all");
  const [page, setPage] = useState(1);
  const list = useResource(`admin-rates-products:${kind}:${shown}:${page}:${search}`, () => financeApi.products({ search, ...(shown === "own" && { own: kind }), page }));
  const [editing, setEditing] = useState<RuleTarget | null>(null);
  const [history, setHistory] = useState<ProductRate | null>(null);

  const products = list.data?.products ?? null;
  const rows = products && products.flatMap((product): Row[] => (sizes ? product.sizes.filter((size) => shown === "all" || sizeHasRule(product, size)).map((size) => ({ key: size._id, product, size })) : [{ key: product._id, product }]));
  const columns: Column<Row>[] = [
    { key: "product", header: sizes ? "Variant" : "Product", primary: true, render: ({ product, size }) => <div className={ui.productCell}><Thumb src={product.image} /><div className={ui.cellStack}><span className={ui.cellPrimary}>{product.name}</span><span className={ui.cellSecondary}>{size ? `${size.label} · ${product.seller}` : product.seller}</span></div></div> },
    { key: "rule", header: "Its own rule", render: ({ product, size }) => <RuleSummary rule={size ? { rate: size.own, bands: size.bands } : product} next={product.next} otherwise="None" /> },
    { key: "now", header: "Counts today", render: ({ product, size }) => <div className={ui.cellStack}>{(size ? [size] : product.sizes).map((entry) => <Counts key={entry._id} size={entry} named={!size} />)}</div> },
    { key: "actions", header: "", align: "right", render: ({ product, size }) => <RuleActions name={size ? `${product.name}, ${size.label}` : product.name} canWrite={canWrite} onEdit={() => setEditing(productTarget(rates, product, size))} onHistory={() => setHistory(product)} /> },
  ];
  return (
    <>
      <Toolbar end={<Segmented label="Products shown" value={shown} onChange={(value) => { setShown(value); setPage(1); }} options={[{ value: "own", label: "With their own rule" }, { value: "all", label: "All" }]} />}>
        <SearchInput value={search} onChange={(value) => { setSearch(value); setPage(1); }} placeholder="Search sellers' products" label="Search sellers' products" />
      </Toolbar>
      <DataTable label={sizes ? "Rules by variant" : "Rules by product"} columns={columns} rows={rows} rowKey={(row) => row.key} loading={list.loading} error={list.error} onRetry={list.reload}
        empty={{ icon: PackageIcon, title: shown === "own" ? "None has its own rule yet" : "No products found", text: shown === "own" ? "Choose All to find a product and give it a rule." : "GreenFarm's own products aren't listed: their whole price is already GreenFarm's." }} />
      {list.data && <Pagination page={list.data.pagination.page} totalPages={list.data.pagination.totalPages} total={list.data.pagination.total} pageSize={list.data.pagination.limit} noun="products" onChange={setPage} />}
      {editing && <RuleDialog target={editing} max={rates.max} raisesFrom={rates.raisesFrom} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); onSaved(); }} />}
      {history && <HistoryDialog title={history.name} history={history.history} sizeName={(id) => history.sizes.find((size) => size._id === id)?.label} onClose={() => setHistory(null)} />}
    </>
  );
}
