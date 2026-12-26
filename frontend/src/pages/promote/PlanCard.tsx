/**
 * PlanCard: one advertising plan: a drawing of where it is shown, its price for all its days, every place with the ones
 * it includes ticked (so two cards can be compared line by line), and Choose. Module: promote. Parent: Plans.tsx.
 * Props: kind, plan (planRules.ts), places (all the places of this kind), to and from (where Choose goes, and the page the
 * sellers' sign-in comes back to; only given to a visitor who has to sign in).
 */
import { CheckIcon, MinusIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { cedis } from "../../utils/brandTimes";
import PlaceDrawing from "./PlaceDrawing";
import type { Kind, Place, Plan } from "./planRules";
import styles from "./Plans.module.css";

export default function PlanCard({ kind, plan, places, to, from }: { kind: Kind; plan: Plan; places: readonly Place[]; to: string; from?: string }) {
  const { name, text, days, price, recommended } = plan;
  const length = `${days} day${days === 1 ? "" : "s"}`;
  return (
    <li className={styles.card} data-recommended={recommended || undefined}>
      {recommended && <p className={styles.badge}>Recommended</p>}
      <div className={styles.cardTop}>
        <PlaceDrawing kind={kind} place={plan.places[0] ?? ""} behind={plan.places.length - 1} />
        <div><h3>{name}</h3><p>{text}</p></div>
      </div>
      <p className={styles.price}>{price ? <><strong>{cedis(price)}</strong> for {length}</> : <><b>We send you the price</b> {length}</>}</p>
      <ul className={styles.included} aria-label={`Where ${name} is shown`}>
        {places.map(({ id, name: place }) => plan.places.includes(id)
          ? <li key={id}><CheckIcon aria-hidden="true" />{place}</li>
          : <li key={id} className={styles.without}><MinusIcon aria-hidden="true" /><span className={styles.srOnly}>Not included: </span>{place}</li>)}
      </ul>
      <Link to={to} state={from ? { from } : undefined} className={styles.choose} aria-label={`Choose plan: ${name}, ${price ? `${cedis(price)} for ` : ""}${length}`}>Choose plan</Link>
    </li>
  );
}
