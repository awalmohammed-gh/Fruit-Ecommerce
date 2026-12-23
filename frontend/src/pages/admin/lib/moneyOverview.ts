/**
 * The parts shown in the two charts of the Money overview page. Module: pages/admin/lib. Pure functions, no requests.
 * The server sends the figures (GET /admin/finance/overview); here they are only grouped, so that the parts of a chart
 * always add up to the server's own total: earningParts to `income`, paymentParts to `collected`.
 * Used by pages/admin/finance/overview/. Tests: frontend/tests/money-overview.test.ts.
 */
import type { FinanceOverview } from "../../../frontApisRoute/finance";

/**
 * Names a colour in moneyOverview.module.css. The same money has the same colour in both charts; the percentage shares
 * the sellers' blue, because it is the part GreenFarm keeps of their sales.
 */
export type MoneyTone = "own" | "sellers" | "delivery" | "tax" | "percentage" | "boosts" | "brands";

export interface MoneyPart {
  tone: MoneyTone;
  label: string;
  amount: number;
  /** Its size in the chart, from 0 to 100. A part below zero can't be drawn, so its share is 0. */
  share: number;
}

/** Adds and subtracts money without leftovers like 0.30000000000000004. */
export const sumMoney = (...amounts: number[]) => Math.round(amounts.reduce((sum, amount) => sum + amount, 0) * 100) / 100;

function withShares(parts: Omit<MoneyPart, "share">[]): MoneyPart[] {
  const drawn = parts.reduce((sum, part) => sum + Math.max(part.amount, 0), 0);
  return parts.map((part) => ({ ...part, share: drawn > 0 ? (Math.max(part.amount, 0) / drawn) * 100 : 0 }));
}

/** What GreenFarm earned, by where it came from, after the riders' part and refunds. Adds up to `income`. */
export function earningParts({ ownGoods, commission, delivery, boosts, brandAdverts }: FinanceOverview): MoneyPart[] {
  return withShares([
    { tone: "own", label: "GreenFarm's own products", amount: sumMoney(ownGoods.sold, -ownGoods.refunded) },
    { tone: "percentage", label: "Percentage from sellers' products", amount: sumMoney(commission.taken, -commission.returned) },
    { tone: "delivery", label: "Delivery fees", amount: sumMoney(delivery.fees, -delivery.riders, -delivery.refunded) },
    { tone: "boosts", label: "Boosts", amount: sumMoney(boosts.products.amount, boosts.stores.amount) },
    { tone: "brands", label: "Brand adverts", amount: brandAdverts.amount },
  ]);
}

/** What customers paid, by who the money belongs to, before refunds. Adds up to `collected`. */
export function paymentParts({ ownGoods, sellerGoods, delivery, tax }: FinanceOverview): MoneyPart[] {
  return withShares([
    { tone: "own", label: "GreenFarm's own products", amount: ownGoods.sold },
    { tone: "sellers", label: "Sellers' products", amount: sellerGoods },
    { tone: "delivery", label: "Delivery fees", amount: delivery.fees },
    { tone: "tax", label: "Tax", amount: tax.collected },
  ]);
}

/** The part of customers' orders GreenFarm keeps. Boosts and brand adverts are left out: customers don't pay those. */
export function keptFromOrders(data: FinanceOverview) {
  const fromOrders: MoneyTone[] = ["own", "percentage", "delivery"];
  return sumMoney(...earningParts(data).filter((part) => fromOrders.includes(part.tone)).map((part) => part.amount));
}

/** Whether a written amount, like "GH₵1,284,650.75", needs smaller letters to stay on one line. */
export const isLongAmount = (text: string) => text.length > 11;

/** "65.4%". A part too small to round to 0.1 says so, instead of looking like nothing. */
export function shareText(share: number) {
  return share > 0 && share < 0.05 ? "<0.1%" : `${share.toFixed(1)}%`;
}

export interface Arc { tone: MoneyTone; /** Where it starts on the ring, in percent. */ start: number; length: number }

/** The coloured pieces of the ring, one after another. Parts without money are left out. */
export function ringArcs(parts: MoneyPart[]): Arc[] {
  let start = 0;
  return parts.filter((part) => part.share > 0).map(({ tone, share }) => {
    const arc = { tone, start, length: share };
    start += share;
    return arc;
  });
}
