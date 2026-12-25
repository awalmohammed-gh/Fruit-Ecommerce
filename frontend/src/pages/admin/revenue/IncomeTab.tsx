/**
 * IncomeTab: "GreenFarm's Income" on the Revenue page: the figures, the chart, the sources, where the money goes and every
 * payment, for one period. Module: admin, revenue. API: GET /admin/finance/income and /income/payments (finance:read).
 * The period and the list's filters live in the address. Export saves every payment the list is narrowed to, not only the
 * page on the screen.
 */
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarDaysIcon, CoinsIcon, DownloadIcon, LoaderCircleIcon, ReceiptTextIcon, UsersRoundIcon, WalletIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import { Select } from "../../../components/admin/Filters";
import { ErrorState } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import { financeApi, type IncomePayment } from "../../../frontApisRoute/finance";
import { useResource } from "../../../hooks/useResource";
import { downloadCsv } from "../lib/csv";
import { DEFAULT_DAYS, PERIODS } from "../lib/dashboard";
import { money, plural } from "../lib/format";
import { SOURCE_INFO } from "../lib/incomeSources";
import { changeAgainst, DEFAULT_ROWS, headlineFigures, revenueFilters, SETTLEMENT_TEXT, STATUS_TEXT } from "../lib/revenuePage";
import FigureCard from "./FigureCard";
import IncomeBySource from "./IncomeBySource";
import IncomeTrends from "./IncomeTrends";
import MoneyGoes from "./MoneyGoes";
import RevenueHead, { type RevenueTab } from "./RevenueHead";
import Transactions from "./Transactions";
import styles from "./revenue.module.css";

function saveCsv(payments: IncomePayment[]) {
  downloadCsv("greenfarm-revenue", ["Date", "Reference", "Source", "Description", "Seller or brand", "Paid with", "GreenFarm's income (GHS)", "Status", "Refunded to customer (GHS)", "Settlement"],
    payments.map((row) => [row.at, row.reference, SOURCE_INFO[row.source].name, row.detail, row.from, row.paidBy, row.amount, STATUS_TEXT[row.status], row.refunded, SETTLEMENT_TEXT[row.settlement].label]));
  toast.success(`Exported ${plural(payments.length, "transaction")}`);
}

export default function IncomeTab({ onTab }: { onTab: (tab: RevenueTab) => void }) {
  const [params, setParams] = useSearchParams();
  const [exporting, setExporting] = useState(false);
  const query = revenueFilters(params), { days } = query;
  const { data, error, loading, reload } = useResource(`admin-income:${days}`, () => financeApi.income(days));
  const versus = `vs previous ${days} days`;

  /** Changes the address; the usual values are left out of it. Anything but another page starts again at page 1. */
  const change = (values: Record<string, string>) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (!("page" in values)) next.delete("page");
    for (const [key, value] of Object.entries(values)) {
      if (!value || (key === "days" && value === String(DEFAULT_DAYS)) || (key === "rows" && value === String(DEFAULT_ROWS)) || (key === "page" && value === "1")) next.delete(key);
      else next.set(key, value);
    }
    return next;
  }, { replace: true });

  const exportAll = async () => {
    setExporting(true);
    try {
      const payments = await financeApi.allIncomePayments(query);
      if (payments.length) saveCsv(payments); else toast.error("There is nothing to export");
    } catch (failure) {
      toast.error(errorMessage(failure, "Export failed"));
    } finally {
      setExporting(false);
    }
  };

  const figures = data && headlineFigures(data);
  const card = (key: "income" | "collected" | "sellers" | "tax") => ({ value: money(figures![key].value), change: changeAgainst(figures![key].value, figures![key].before), line: figures![key].line, versus });
  return (
    <>
      <RevenueHead tab="income" onTab={onTab} description="Track GreenFarm's income, marketplace sales, commissions, delivery fees and payouts.">
        <span className={styles.period}><CalendarDaysIcon aria-hidden="true" /><Select label="Period" value={String(days)} onChange={(value) => change({ days: value })} options={PERIODS.map((period) => ({ value: String(period.days), label: period.label }))} /></span>
        <button type="button" className={`${ui.button} ${ui.primary}`} onClick={exportAll} disabled={exporting}>{exporting ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <DownloadIcon aria-hidden="true" />} Export</button>
      </RevenueHead>
      {error && <div className={styles.card}><ErrorState message={error} onRetry={reload} /></div>}
      {!data ? !error && <div className={styles.loading} role="status" aria-label="Adding up the money">{Array.from({ length: 7 }, (_, index) => <span key={index} />)}</div> : (
        <div className={styles.sections} aria-busy={loading}>
          <section className={styles.figures} aria-label="Money in this period">
            <FigureCard icon={CoinsIcon} tone="green" label="Platform Income" info="What GreenFarm keeps from all six sources, after its part of refunds." {...card("income")} />
            <FigureCard icon={WalletIcon} tone="purple" label="Total Funds Collected" info="Everything customers, sellers and brands paid, with the sellers' money, riders' part and tax GreenFarm only holds." {...card("collected")} />
            <FigureCard icon={UsersRoundIcon} tone="amber" label="Seller Payouts" info="The sellers' part of this period's sales: their goods less GreenFarm's percentage, and less boosts paid from earnings." {...card("sellers")} />
            <FigureCard icon={ReceiptTextIcon} tone="red" label="Tax Allocation" info="Tax customers paid in this period. It is kept aside for the tax office and is not income." {...card("tax")} />
          </section>
          <div className={styles.pair}>
            <IncomeTrends data={data} />
            <IncomeBySource data={data} onPayments={(source) => { change({ source, status: "", q: "" }); document.getElementById("transactions")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} />
          </div>
          <MoneyGoes data={data} />
        </div>
      )}
      <Transactions query={query} onQuery={change} />
    </>
  );
}
