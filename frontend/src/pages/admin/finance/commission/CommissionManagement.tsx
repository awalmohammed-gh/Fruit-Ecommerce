/**
 * Commission Management (/admin/finance/percentages): what GreenFarm keeps from sellers' prices. Module: admin, finance.
 * A rule is one percentage and any price ranges. It can be set by default, for a category, a product or a size (variant);
 * the most exact one that says something about the price counts, and in each a price range comes before the percentage.
 * Empty means "ask the more general one"; 0 means GreenFarm takes nothing.
 *
 * API: financeApi.rates, products, rateHistory and testRate (finance:read); saveRate for the Super Admin only. The server
 * checks that, gives sellers their notice, records every change and fixes the amounts when an order is placed.
 */
import { useRef, useState } from "react";
import { HistoryIcon, LayersIcon, PercentIcon, type LucideIcon } from "lucide-react";
import Badge from "../../../../components/admin/Badge";
import DataTable, { type Column } from "../../../../components/admin/DataTable";
import PageHeader from "../../../../components/admin/PageHeader";
import { ErrorState, LoadingState, Notice } from "../../../../components/admin/States";
import { useAdminAuth } from "../../../../context/AdminAuthContext";
import { financeApi, type CategoryRate, type RuleChange } from "../../../../frontApisRoute/finance";
import { useResource } from "../../../../hooks/useResource";
import Calculator from "./Calculator";
import DefaultRanges from "./DefaultRanges";
import HistoryDialog from "./HistoryDialog";
import HistoryTab from "./HistoryTab";
import { LEVEL_ICON } from "./levels";
import { CollectionStatus, HowItWorks, ImportantToKnow, RuleCards, type RuleTab } from "./Overview";
import ProductRules from "./ProductRules";
import RuleActions from "./RuleActions";
import RuleDialog, { type RuleStart } from "./RuleDialog";
import RuleSummary from "./RuleSummary";
import { categoryRules } from "./ruleText";
import { categoryTarget, normalTarget, type RuleTarget } from "./ruleTargets";
import ui from "../../../../components/admin/ui.module.css";
import pages from "../../pages.module.css";
import styles from "./commission.module.css";

const title = <div className={styles.heading}><span className={`${styles.tile} ${styles.tileLarge}`} data-level="normal"><PercentIcon aria-hidden="true" /></span><PageHeader title="Commission Management" description="The percentage GreenFarm keeps from sellers' prices." /></div>;

export default function CommissionManagement() {
  const { admin } = useAdminAuth();
  const canWrite = admin?.platformRole === "super-admin";
  const { data: rates, error, reload } = useResource("admin-rates", financeApi.rates);
  const [tab, setTab] = useState<RuleTab>("ranges");
  const [editing, setEditing] = useState<{ target: RuleTarget; open?: RuleStart | undefined } | null>(null);
  const [history, setHistory] = useState<{ title: string; history: RuleChange[] } | null>(null);
  const rules = useRef<HTMLElement>(null);

  if (!rates) return <>{title}{error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading the commission rules" />}</>;

  const openTab = (next: RuleTab) => { setTab(next); rules.current?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
  const editDefault = (open?: RuleStart) => setEditing({ target: normalTarget(rates), open });
  const tabs: { value: RuleTab; label: string; icon: LucideIcon; count?: number }[] = [
    { value: "ranges", label: "Price ranges", icon: LayersIcon, count: rates.normal.bands.length }, { value: "categories", label: "Categories", icon: LEVEL_ICON.category, count: categoryRules(rates) },
    { value: "products", label: "Products", icon: LEVEL_ICON.product, count: rates.own.products }, { value: "sizes", label: "Variants & units", icon: LEVEL_ICON.size, count: rates.own.sizes }, { value: "history", label: "History", icon: HistoryIcon },
  ];
  const columns: Column<CategoryRate>[] = [
    { key: "name", header: "Category", primary: true, render: (category) => <span className={pages.badgeRow}><span className={ui.cellPrimary}>{category.name}</span>{!category.isActive && <Badge tone="neutral">Hidden</Badge>}</span> },
    { key: "rule", header: "GreenFarm keeps", render: (category) => <RuleSummary rule={category} next={category.next} otherwise="The default rule" /> },
    { key: "actions", header: "", align: "right", render: (category) => <RuleActions name={category.name} canWrite={canWrite} onEdit={() => setEditing({ target: categoryTarget(rates, category) })} onHistory={() => setHistory({ title: category.name, history: category.history })} /> },
  ];
  return (
    <div className={styles.page}>
      <div className={styles.top}>{title}<CollectionStatus {...rates} /></div>
      {!canWrite && <Notice tone="info">You can look at the rules and use the calculator. Only the Super Admin can change them.</Notice>}
      <RuleCards rates={rates} onOpen={openTab} onChange={canWrite ? () => editDefault() : undefined} />
      <div className={styles.columns}>
        <div className={styles.main}>
          <HowItWorks />
          <section ref={rules} className={`${ui.panel} ${ui.panelFlush} ${styles.rules}`} aria-label="Commission rules">
            <div className={styles.tabs} role="tablist" aria-label="Commission rules">
              {tabs.map(({ value, label, icon: Icon, count }) => <button key={value} type="button" role="tab" aria-selected={value === tab} className={styles.tab} onClick={() => setTab(value)}><Icon aria-hidden="true" /> {label}{count !== undefined && <span className={styles.count}>{count}</span>}</button>)}
            </div>
            {tab === "ranges" ? <DefaultRanges rates={rates} canWrite={canWrite} onEdit={editDefault} onHistory={() => setHistory({ title: "Default rule", history: rates.normal.history })} />
              : tab === "categories" ? <DataTable label="Rules by category" columns={columns} rows={rates.categories} rowKey={(category) => category.slug} empty={{ title: "No categories yet" }} />
              : tab === "history" ? <HistoryTab />
              : <ProductRules key={tab} rates={rates} sizes={tab === "sizes"} canWrite={canWrite} onSaved={reload} />}
          </section>
        </div>
        <aside className={styles.side} aria-label="Calculator and notes"><Calculator max={rates.max} /><ImportantToKnow /></aside>
      </div>
      {editing && <RuleDialog {...editing} max={rates.max} raisesFrom={rates.raisesFrom} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {history && <HistoryDialog {...history} sizeName={() => undefined} onClose={() => setHistory(null)} />}
    </div>
  );
}
