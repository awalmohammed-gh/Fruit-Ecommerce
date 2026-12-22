/**
 * SellerScores: a store's performance in three rows (Quality, Customer rating, Shipping speed) and a "How is this
 * worked out?" explanation. Module: following stores and seller scores. Used by components/product/SellerCard.tsx,
 * components/vendor/StoreAbout.tsx and pages/seller/SellerOverview.tsx (tips={true} adds what to do about a low one).
 * Props: standing (from the store's profile or the seller overview), tips.
 * A new seller (fewer than 5 finished orders in 90 days) gets a line saying so instead of quality and speed; the
 * customer rating shows whenever there are reviews. Scores are written as words and numbers, never colour alone.
 * Styles in SellerScores.module.css (storefront colours, with the seller workspace's theme variables where set).
 */
import { Clock, ShieldCheck, Star, Sparkles } from "lucide-react";
import type { SellerStanding } from "../../frontApisRoute/vendors";
import { STANDING_EXPLAINED, readyText, scoreTone, scoreWord } from "../../utils/sellerStanding";
import s from "./SellerScores.module.css";

const TIPS = {
  quality: "Confirm orders quickly and only cancel when you must. Check goods before they leave, so nothing needs a refund.",
  speed: "Pack orders soon after they arrive, and mark them Packed so the rider can collect them.",
  rating: "Clear photos and honest descriptions help shoppers get what they expect.",
};

function Bar({ score }: { score: number }) {
  return <span className={s.bar} aria-hidden="true"><span data-tone={scoreTone(score)} style={{ width: `${Math.max(4, score)}%` }} /></span>;
}

export default function SellerScores({ standing, tips = false }: { standing: SellerStanding; tips?: boolean }) {
  const { newSeller, quality, speedScore, readyHours, rating, reviewCount } = standing;
  const ratingScore = reviewCount ? rating * 20 : null;
  return (
    <div className={s.scores}>
      {newSeller && (
        <p className={s.newSeller}><Sparkles aria-hidden="true" />
          <span><strong>New seller.</strong> Scores show after 5 finished orders{standing.orders ? ` (${standing.orders} so far)` : ""}.</span>
        </p>
      )}
      <dl className={s.rows}>
        {quality !== null && (
          <div className={s.row}>
            <dt><ShieldCheck aria-hidden="true" />Quality</dt>
            <dd><Bar score={quality} /><span className={s.value}>{quality}%</span><span className={s.word}>{scoreWord(quality)}</span></dd>
            {tips && quality < 80 && <dd className={s.tip}>{TIPS.quality}</dd>}
          </div>
        )}
        <div className={s.row}>
          <dt><Star aria-hidden="true" data-tone="star" />Customer rating</dt>
          <dd>{reviewCount
            ? <><span className={s.value}>{rating.toFixed(1)}</span><span className={s.word}>out of 5, {reviewCount} {reviewCount === 1 ? "review" : "reviews"}</span></>
            : <span className={s.word}>No reviews yet</span>}</dd>
          {tips && ratingScore !== null && ratingScore < 80 && <dd className={s.tip}>{TIPS.rating}</dd>}
        </div>
        {readyHours !== null && speedScore !== null && (
          <div className={s.row}>
            <dt><Clock aria-hidden="true" />Shipping speed</dt>
            <dd><Bar score={speedScore} /><span className={s.value}>{readyText(readyHours)}</span></dd>
            {tips && speedScore < 80 && <dd className={s.tip}>{TIPS.speed}</dd>}
          </div>
        )}
      </dl>
      <details className={s.explain}>
        <summary>How is this worked out?</summary>
        <dl>
          {STANDING_EXPLAINED.map(([term, text]) => <div key={term}><dt>{term}</dt><dd>{text}</dd></div>)}
        </dl>
      </details>
    </div>
  );
}
