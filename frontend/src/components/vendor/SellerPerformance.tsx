/**
 * SellerPerformance: a store's scores in words, one line each: shipping speed, quality, customer rating and
 * cancellation rate. Module: following stores and seller scores. Used by components/product/SellerCard.tsx; the store
 * page and the seller's Home page show the same scores with their figures (SellerScores.tsx).
 * Props: standing (from the store's public profile).
 * The heading opens the explanation of how the scores are worked out. A line with nothing to go on yet says so, and a
 * new seller (fewer than 5 finished orders in 90 days) gets a note saying when scores show. The mark beside each line
 * changes shape as well as colour, and the word always says the same thing.
 */
import { CircleAlert, CircleCheck, CircleDashed, Info, Star } from "lucide-react";
import type { SellerStanding } from "../../frontApisRoute/vendors";
import { STANDING_EXPLAINED, cancellationScore, scoreTone, scoreWord } from "../../utils/sellerStanding";
import s from "./SellerPerformance.module.css";

const MARKS = { good: Star, fair: CircleCheck, poor: CircleAlert };

export default function SellerPerformance({ standing }: { standing: SellerStanding }) {
  const { newSeller, orders, quality, speedScore, cancellationRate, rating, reviewCount } = standing;
  const lines: { label: string; score: number | null; empty?: string; note?: string }[] = [
    { label: "Shipping speed", score: speedScore },
    { label: "Quality score", score: quality },
    { label: "Customer rating", score: reviewCount ? rating * 20 : null, empty: "No reviews yet", note: `${rating.toFixed(1)}/5` },
    { label: "Cancellation rate", score: cancellationRate == null ? null : cancellationScore(cancellationRate) },
  ];
  return (
    <div className={s.performance}>
      <details className={s.explain}>
        <summary>
          <h3>Seller performance</h3>
          <Info aria-hidden="true" />
          <span className="sr-only">How is this worked out?</span>
        </summary>
        <dl>
          {STANDING_EXPLAINED.map(([term, text]) => <div key={term}><dt>{term}</dt><dd>{text}</dd></div>)}
        </dl>
      </details>
      <dl className={s.lines}>
        {lines.map(({ label, score, empty = "Not rated yet", note }) => {
          const tone = score === null ? "none" : scoreTone(score);
          const Mark = tone === "none" ? CircleDashed : MARKS[tone];
          return (
            <div key={label} className={s.line}>
              <dt><span className={s.mark} data-tone={tone}><Mark aria-hidden="true" /></span>{label}:</dt>
              <dd>{score === null ? <span className={s.empty}>{empty}</span>
                : <><strong>{scoreWord(score)}</strong>{note && <span className={s.note}> ({note})</span>}</>}</dd>
            </div>
          );
        })}
      </dl>
      {newSeller && <p className={s.newSeller}><strong>New seller.</strong> Scores show after 5 finished orders{orders ? ` (${orders} so far)` : ""}.</p>}
    </div>
  );
}
