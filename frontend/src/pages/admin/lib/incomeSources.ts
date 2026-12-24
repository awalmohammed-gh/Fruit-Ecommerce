/**
 * What each source of GreenFarm's money is, in words, with its chart colour, and the chart's column labels.
 * Module: pages/admin/lib. Used by pages/admin/components/IncomeSources.tsx and components/admin/IncomeChart.tsx.
 * The colours are the first six of the charts' categorical order, checked for colour blindness (each pair next to each
 * other in a stacked column stays apart); four are light on white, so the chart also has a legend with amounts and a
 * table view. A source keeps its colour whatever the period, so a colour always means the same money.
 */
import type { Income, IncomeSource } from "../../../frontApisRoute/finance";

export interface SourceInfo {
  /** Short name for the legend, cards and table. */
  name: string;
  color: string;
  /** What this money is, in one sentence. */
  what: string;
  /** How it is counted. */
  how: string;
  /** What one payment is called: "order", "boost"... */
  noun: [one: string, many: string];
  /** Where it is managed, when there is such a page. */
  link: { to: string; label: string } | null;
}

export const SOURCE_INFO: Record<IncomeSource, SourceInfo> = {
  "own-goods": {
    name: "GreenFarm's own goods", color: "#257de0",
    what: "What customers paid for the products GreenFarm sells itself, from its own store.",
    how: "Counted on the day the customer paid, once the order was delivered. Delivery and tax are not included.",
    noun: ["order", "orders"], link: { to: "/admin/products", label: "GreenFarm's products" },
  },
  commission: {
    name: "Percentage from sellers", color: "#f47230",
    what: "The part of each seller's sale GreenFarm keeps. The seller receives the rest.",
    how: "Each order keeps the percentage that counted when it was placed. Counted on the day the customer paid.",
    noun: ["order", "orders"], link: { to: "/admin/finance/percentages", label: "Commission" },
  },
  delivery: {
    name: "Delivery fees", color: "#00b894",
    what: "What customers paid for delivery, including the charge for each extra seller on one trip, less the riders' part.",
    how: "The rider's part is taken off each order. Orders collected at the store have no rider.",
    noun: ["order", "orders"], link: { to: "/admin/delivery/rates", label: "Delivery fees" },
  },
  "product-boosts": {
    name: "Product Boosts", color: "#f2a600",
    what: "What sellers paid to show a product as Sponsored on the home page, in its category and in searches.",
    how: "Counted on the day the payment came through, by mobile money or from the seller's earnings. Unpaid boosts are not counted.",
    noun: ["boost", "boosts"], link: { to: "/admin/marketplace/boosts", label: "Boosts" },
  },
  "store-adverts": {
    name: "Official Store adverts", color: "#ee7fac",
    what: "What sellers paid to show their whole store on the home page and the Vendors page.",
    how: "Counted on the day the payment came through, by mobile money or from the seller's earnings. Unpaid adverts are not counted.",
    noun: ["advert", "adverts"], link: { to: "/admin/marketplace/boosts", label: "Boosts" },
  },
  "brand-adverts": {
    name: "Brand adverts", color: "#008a17",
    what: "What other businesses paid to show a picture advert in the store.",
    how: "Counted on the day the money arrived, once Finance has confirmed it. Money given back to a brand isn't taken off here by itself.",
    noun: ["advert", "adverts"], link: { to: "/admin/finance/brand-payments", label: "Brand payments" },
  },
};

const short = (value: Date, options: Intl.DateTimeFormatOptions) => value.toLocaleDateString("en-GB", { timeZone: "UTC", ...options });

/** One column of the income chart: its axis label, its full name, and each source's money in it. */
export interface IncomeColumn { label: string; detail: string; start: Date; values: Record<IncomeSource, number>; total: number }

/** A chart column's axis label and full name. A week or month cut short by the period's start says from which day. */
export function columnName(bucket: { start: string; end: string }, unit: Income["unit"]) {
  const start = new Date(bucket.start), last = new Date(new Date(bucket.end).getTime() - 86_400_000);
  const label = unit === "month" ? short(start, { month: "short" }) : short(start, { day: "numeric", month: "short" });
  const detail = unit === "day" ? short(start, { weekday: "long", day: "numeric", month: "long" })
    : unit === "week" ? `${short(start, { day: "numeric", month: "short" })} to ${short(last, { day: "numeric", month: "short" })}`
    : start.getUTCDate() === 1 ? short(start, { month: "long", year: "numeric" }) : `${short(start, { day: "numeric", month: "long" })} to ${short(last, { day: "numeric", month: "long", year: "numeric" })}`;
  return { start, label, detail };
}

/** The income chart's columns with their names. */
export function incomeColumns({ buckets, unit }: Pick<Income, "buckets" | "unit">): IncomeColumn[] {
  return buckets.map((bucket) => {
    const total = Math.round(Object.values(bucket.values).reduce((sum, value) => sum + value, 0) * 100) / 100;
    return { ...columnName(bucket, unit), values: bucket.values, total };
  });
}
