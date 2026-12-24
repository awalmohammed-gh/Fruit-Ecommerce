/**
 * AdminPreorders (/admin/preorders): every selling option on pre-order across the marketplace (feature: pre-orders).
 * Module: pages/admin. The page holds the filters (in the address), the chosen rows and which window is open; its parts
 * are in pages/admin/preorders and its rules in lib/preorderPage.ts. ?view=own is GreenFarm's own side, which also lists
 * the customers waiting for GreenFarm's goods.
 *
 * What each person can do (the server checks every request again): reading needs an orders permission. For GreenFarm's own
 * products, Create Pre-order, editing, stopping and opening need catalog:write; recording goods and changing the date
 * need catalog:write and orders:write. Sellers do all of this for their own; stopping a seller is on the seller's page.
 * API: adminPreorders.all (list, counts, figures, filter choices), ownPreorders (goods, dates, waiting customers) and
 * productsApi.update (stop and open).
 */
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarClockIcon, ChevronDownIcon, CirclePauseIcon, CirclePlayIcon, CopyIcon, DownloadIcon, ExternalLinkIcon, EyeIcon, LayersIcon, PackageCheckIcon, PencilIcon, PlusIcon, ShoppingBagIcon, SquareCheckIcon, StoreIcon, XIcon } from "lucide-react";
import toast, { errorMessage } from "../../components/toast/toast";
import ActionMenu, { type MenuAction } from "../../components/admin/ActionMenu";
import { Tabs } from "../../components/admin/Filters";
import { ConfirmDialog } from "../../components/admin/Modal";
import Panel from "../../components/admin/Panel";
import { ArrivalDialog, DateDialog, WaitingOrders } from "../../components/admin/PreorderBoard";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useAdminPreferences } from "../../context/AdminPreferencesContext";
import { adminCan } from "../../frontApisRoute/auth";
import { adminPreorders, ownPreorders, type PlatformPreorderOption } from "../../frontApisRoute/preorders";
import { productsApi } from "../../frontApisRoute/products";
import { adminLive, ORDER_DUTIES, PRODUCT_DUTIES, useLiveChanges } from "../../hooks/useLiveChanges";
import { useResource } from "../../hooks/useResource";
import { productPath } from "../../utils/links";
import { downloadCsv } from "./lib/csv";
import { number, plural } from "./lib/format";
import { byProduct, canReopen, canStop, filtersFrom, listingId, rowKey, statusText, TABS } from "./lib/preorderPage";
import OrderPager from "./orders/OrderPager";
import CreatePreorder from "./preorders/CreatePreorder";
import PreorderCards from "./preorders/PreorderCards";
import PreorderDetails from "./preorders/PreorderDetails";
import PreorderFilters from "./preorders/PreorderFilters";
import PreorderHero from "./preorders/PreorderHero";
import PreordersTable from "./preorders/PreordersTable";
import ui from "../../components/admin/ui.module.css";
import shared from "./orders/orders.module.css";
import styles from "./preorders/preorders.module.css";

function saveCsv(options: PlatformPreorderOption[]) {
  downloadCsv("greenfarm-preorders", ["Listing ID", "Product", "Size", "Seller", "Status", "Reserved", "Limit", "Still to come", "Price (GHS)", "Order deadline", "Expected from", "Expected to"],
    options.map((option) => [listingId(option), option.name, option.label, option.seller?.name ?? "", statusText(option).label, option.reserved, option.limit, option.waiting, option.price, option.closesAt.slice(0, 10), option.expectedFrom.slice(0, 10), option.expectedTo?.slice(0, 10) ?? ""]));
  toast.success(`Exported ${plural(options.length, "listing")}`);
}

type Open = { kind: "view" | "arrival" | "date"; option: PlatformPreorderOption } | { kind: "stop"; options: PlatformPreorderOption[] } | { kind: "create" } | null;

export default function AdminPreorders() {
  const { preferences } = useAdminPreferences();
  const { admin } = useAdminAuth();
  const canEdit = adminCan(admin, "catalog:write"), canRecord = canEdit && adminCan(admin, "orders:write"), canSellers = adminCan(admin, "vendors:read", "vendors:manage");
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<Open>(null);
  const [keys, setKeys] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const filters = filtersFrom(params, preferences.pageSize), own = filters.owner === "own";
  const list = useResource(`admin-preorders:${JSON.stringify(filters)}`, () => adminPreorders.all(filters));
  const board = useResource(own ? "admin-preorders-own" : null, ownPreorders.list);
  const { data } = list, rows = data?.options ?? null;
  // Only rows on the screen can be chosen, so nobody changes a listing they can't see.
  const chosen = rows?.filter((option) => keys.includes(rowKey(option))) ?? [];

  const reload = () => { list.reload(); if (own) board.reload(); };
  // New pre-orders, goods recorded and dates changed elsewhere show within seconds; an open window stays as it is.
  useLiveChanges(adminCan(admin, ...ORDER_DUTIES, ...PRODUCT_DUTIES) ? adminLive(admin?._id) : null, ["orders", "products"], reload);

  const setFilter = (key: string, value: string) => {
    setKeys([]);
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value); else next.delete(key);
      if (key !== "page") next.delete("page");
      return next;
    }, { replace: key !== "page" });
  };
  /** Clears what was searched and filtered; the side, the tab and the rows per page stay. */
  const clearFilters = () => {
    setKeys([]);
    setParams((current) => new URLSearchParams([...current].filter(([key]) => ["view", "state", "rows"].includes(key))));
  };

  /** Stops or opens GreenFarm's listings, a product at a time, and says how many went through. */
  const setStopped = async (options: PlatformPreorderOption[], paused: boolean) => {
    setSaving(true);
    let changed = 0, problem = "";
    for (const [productId, sizes] of byProduct(options)) {
      try {
        await productsApi.update(productId, { variants: sizes.map(({ variantId }) => ({ _id: variantId, preorder: { paused } })) });
        changed += sizes.length;
      } catch (error) {
        problem = errorMessage(error, "Unable to change this");
      }
    }
    setSaving(false);
    setOpen(null);
    setKeys([]);
    if (changed) toast.success(`${plural(changed, "listing")} ${paused ? "stopped taking pre-orders" : "opened for pre-orders again"}`);
    if (problem) toast.error(problem);
    reload();
  };

  const actionsFor = (option: PlatformPreorderOption): MenuAction[] => {
    const { seller } = option;
    return [
      { label: "View details", icon: EyeIcon, onSelect: () => setOpen({ kind: "view", option }) },
      ...(seller?.own && canRecord ? [
        { label: "Goods arrived", icon: PackageCheckIcon, onSelect: () => setOpen({ kind: "arrival", option }) },
        { label: "Change date", icon: CalendarClockIcon, onSelect: () => setOpen({ kind: "date", option }) },
      ] : []),
      ...(seller?.own && canEdit ? [{ label: "Edit product", icon: PencilIcon, to: `/admin/products/${option.productId}/edit?step=prices` }] : []),
      ...(seller ? [{ label: "Customer orders", icon: ShoppingBagIcon, to: `/admin/orders?stage=preorders&vendor=${seller._id}` }] : []),
      ...(option.state !== "hidden" ? [{ label: "See it in the shop", icon: ExternalLinkIcon, to: productPath({ _id: option.productId, slug: option.slug }) }] : []),
      ...(seller && !seller.own && canSellers ? [{ label: "Seller's page", icon: StoreIcon, to: `/admin/vendors/${seller._id}` }] : []),
      { label: "Copy listing ID", icon: CopyIcon, onSelect: () => void navigator.clipboard.writeText(listingId(option)).then(() => toast.success(`${listingId(option)} copied`), () => toast.error("Your browser didn't allow copying")) },
      ...(canEdit && canReopen(option) ? [{ label: "Take pre-orders again", icon: CirclePlayIcon, separated: true, onSelect: () => void setStopped([option], false) }] : []),
      ...(canEdit && canStop(option) ? [{ label: "Stop new pre-orders", icon: CirclePauseIcon, danger: true, separated: true, onSelect: () => setOpen({ kind: "stop", options: [option] }) }] : []),
    ];
  };
  const stoppable = canEdit ? chosen.filter(canStop) : [], reopenable = canEdit ? chosen.filter(canReopen) : [];
  const bulk: MenuAction[] = [
    { label: `Export (${number(chosen.length)})`, icon: DownloadIcon, onSelect: () => saveCsv(chosen) },
    ...(reopenable.length ? [{ label: `Take pre-orders again (${number(reopenable.length)})`, icon: CirclePlayIcon, onSelect: () => void setStopped(reopenable, false) }] : []),
    ...(rows && chosen.length < rows.length ? [{ label: "Choose every listing on this page", icon: SquareCheckIcon, onSelect: () => setKeys(rows.map(rowKey)) }] : []),
    ...(stoppable.length ? [{ label: `Stop new pre-orders (${number(stoppable.length)})`, icon: CirclePauseIcon, danger: true, separated: true, onSelect: () => setOpen({ kind: "stop", options: stoppable }) }] : []),
  ];

  // A card opens what it counts, on the same side and for the same seller.
  const scope = own ? "&view=own" : filters.vendor ? `&vendor=${filters.vendor}` : "";
  const hrefs = { orders: `/admin/orders?stage=preorders${own ? "&store=greenfarm" : scope}`, waiting: `/admin/preorders?state=waiting${scope}`, late: `/admin/preorders?state=late${scope}` };
  const done = ({ message }: { message: string }) => { setOpen(null); toast.success(message); reload(); };

  return (
    <div className={styles.page}>
      <PreorderHero />
      {(data || list.loading) && <PreorderCards figures={data?.figures} hrefs={hrefs} />}

      <div className={styles.sides}>
        <Tabs label="Whose pre-orders" value={own ? "own" : "all"} onChange={(value) => { setKeys([]); setParams(value === "own" ? { view: "own" } : {}); }}
          tabs={[{ value: "all", label: "All Sellers", count: data?.owners.all }, { value: "own", label: "GreenFarm's Own", count: data?.owners.own }]} />
        {canEdit && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setOpen({ kind: "create" })}><PlusIcon aria-hidden="true" /> Create Pre-order</button>}
      </div>

      <Panel flush className={styles.panel}>
        <div className={styles.states} role="tablist" aria-label="Listing status">
          {TABS.map(({ value, label }) => (
            <button key={value} type="button" role="tab" aria-selected={filters.state === value} data-late={value === "late" && !!data?.counts.late ? "" : undefined} onClick={() => setFilter("state", value)}>
              {label}{data && <span>{number(data.counts[value || "all"])}</span>}
            </button>
          ))}
        </div>
        <PreorderFilters filters={filters} choices={data?.choices} onChange={setFilter} onClear={clearFilters} />
        <PreordersTable rows={rows} loading={list.loading} error={list.error} onRetry={list.reload} filtered={!!(filters.state || filters.q || filters.dates || filters.vendor || filters.category)}
          chosen={chosen} onChoose={setKeys} onView={(option) => setOpen({ kind: "view", option })} actionsFor={actionsFor} />
        {data && <OrderPager pagination={data.pagination} noun="listing" onPage={(page) => setFilter("page", String(page))} onRows={(size) => setFilter("rows", size)} />}
      </Panel>
      {own && <WaitingOrders board={board} orderLink={(order) => `/admin/orders?q=${order.number}`} />}

      {chosen.length > 0 && (
        <div className={shared.chosen} role="status">
          <span>{plural(chosen.length, "listing")} chosen</span>
          <ActionMenu label={`Bulk actions for ${plural(chosen.length, "listing")}`} className={`${ui.button} ${ui.secondary}`} actions={bulk}><LayersIcon aria-hidden="true" /> Bulk Actions <ChevronDownIcon aria-hidden="true" /></ActionMenu>
          <button type="button" className={ui.iconButton} aria-label="Choose none" onClick={() => setKeys([])}><XIcon aria-hidden="true" /></button>
        </div>
      )}

      {open?.kind === "view" && <PreorderDetails option={open.option} onClose={() => setOpen(null)}
        {...(open.option.seller?.own && canRecord && { onArrival: () => setOpen({ kind: "arrival", option: open.option }), onDate: () => setOpen({ kind: "date", option: open.option }) })} />}
      {open?.kind === "arrival" && <ArrivalDialog option={open.option} client={ownPreorders} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === "date" && <DateDialog option={open.option} client={ownPreorders} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === "create" && <CreatePreorder onClose={() => setOpen(null)} onCreated={(name) => done({ message: `${name} is open for pre-orders` })} />}
      {open?.kind === "stop" && <ConfirmDialog open busy={saving} title={`Stop new pre-orders for ${open.options.length === 1 ? open.options[0]!.name : plural(open.options.length, "listing")}?`} confirmLabel="Stop new pre-orders"
        message="Customers can't pre-order from now on. Orders already placed go on as before, and you can open it again." onClose={() => setOpen(null)} onConfirm={() => void setStopped(open.options, true)} />}
    </div>
  );
}
