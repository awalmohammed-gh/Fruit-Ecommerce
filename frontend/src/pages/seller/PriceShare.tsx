/**
 * PriceShare: what the seller receives for the price being typed, under the price in the product form.
 * Module: pages/seller. Used by SellerProductForm (through SellingOptionsEditor's `receives`).
 *
 * With price ranges the percentage depends on the price, so it also lists the percentage for every price, now and
 * after an announced change, and warns when a lower price would pay the seller more. It never stops them: the price is theirs to choose.
 * Props: info (GET /vendors/:slug/commission), category, size (a saved size's id, null for a new one), price in cedis.
 * Display only: the server works out the real figures when an order is placed (backend/services/commission.ts).
 */
import { percentText, split } from "../../utils/commission";
import { betterBelow, rateAt, stepsIn, type RatePlace } from "../../utils/commissionRanges";
import { nextChange, placesOf, type CommissionInfo } from "../../utils/sellerCommission";
import { rangeText } from "../admin/finance/commission/ruleText";
import { date, money } from "../admin/lib/format";
import styles from "./PriceShare.module.css";

interface PriceShareProps { info: CommissionInfo; category: string; size: string | null; price: number }

export default function PriceShare({ info, category, size, price }: PriceShareProps) {
  if (!info.startsAt) return null;
  const pesewas = Math.round(price * 100), places = placesOf(info, category, size), { rate } = rateAt(places, pesewas);
  const next = nextChange(info, category, size, pesewas), starts = info.on ? null : info.startsAt;
  if (!rate && !next && stepsIn(places).length === 1) return null;

  const from = (day: string, percent: number) => `From ${date(day)} you will receive ${money(split(price, percent).receive)}. GreenFarm will keep ${percentText(percent)}.`;
  /** Why a lower price is worth more, or null. `day`: when these percentages start to count, or null for now. */
  const warning = (asked: RatePlace[], day: string | null) => {
    const better = betterBelow(asked, pesewas);
    return better && `${day ? `From ${date(day)} a` : "A"} lower price pays you more: at ${money(better.price / 100)} you receive ${money(better.receive / 100)}.${better.enough ? ` To receive as much at a higher price, charge ${money(better.enough / 100)} or more.` : ""}`;
  };
  /** The percentage for every price, when it isn't the same for all of them. */
  const list = (asked: RatePlace[], day: string | null) => {
    const steps = stepsIn(asked);
    return steps.length > 1 && (
      <span className={styles.steps}>GreenFarm's percentage by price{day && ` from ${date(day)}`}:
        {steps.map((step) => <span key={step.from} data-now={(step.from <= pesewas && (step.below == null || pesewas < step.below)) || undefined}>{rangeText(step)}: {percentText(step.rate)}</span>)}
      </span>
    );
  };
  const lower = warning(places, starts) ?? (next && warning(next.places, next.from));
  return (
    <>
      <span className={styles.receives}>
        {!starts || !rate ? `You will receive ${money(split(price, rate).receive)}. GreenFarm keeps ${rate ? percentText(rate) : "nothing"}.` : from(starts, rate)}
        {next && ` ${from(next.from, next.rate)}`}
      </span>
      {lower && <span className={styles.lower}>{lower}</span>}
      {list(places, starts)}
      {next && list(next.places, next.from)}
    </>
  );
}
