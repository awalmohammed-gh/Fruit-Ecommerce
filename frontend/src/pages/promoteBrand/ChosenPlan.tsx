/**
 * ChosenPlan: the plan a business chose on /promote, beside the request form, in the same dark card as there. Module:
 * promoteBrand. Parent: PromoteBrand.tsx.
 * Props: plan (null: GreenFarm chooses it), designed (GreenFarm makes the picture), designFee (null: priced later), start
 * and end (once chosen). Display only: "Change plan" goes back to the plans, and what was typed is kept (draft.ts).
 */
import { CheckIcon, MinusIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { BRAND_PLACES, type OfferedPackage } from "../../frontApisRoute/brands";
import { cedis, moment } from "../../utils/brandTimes";
import PlaceDrawing from "../promote/PlaceDrawing";
import { PLANS } from "./form";
import styles from "./PromoteBrand.module.css";

interface ChosenPlanProps { plan: OfferedPackage | null; designed: boolean; designFee: number | null; start: string; end: Date | null }
export default function ChosenPlan({ plan, designed, designFee, start, end }: ChosenPlanProps) {
  return (
    <aside className={styles.plan} aria-label="Your plan">
      <div className={styles.planTop}>
        {plan && <PlaceDrawing kind="brand" place={plan.places[0] ?? ""} behind={plan.places.length - 1} />}
        <div>
          <h2>{plan ? plan.name : "We choose for you"}</h2>
          <p>{plan ? `${plan.price ? `${cedis(plan.price)} for ` : ""}${plan.days} day${plan.days === 1 ? "" : "s"}` : "We look at your advert and pick the best plan. You see the price before you pay."}</p>
        </div>
        <Link to={PLANS} className={styles.changePlan}>{plan ? "Change plan" : "Choose a plan myself"}</Link>
      </div>
      {plan && <ul className={styles.planPlaces} aria-label="Where it is shown">
        {BRAND_PLACES.map(({ value, label }) => plan.places.includes(value)
          ? <li key={value}><CheckIcon aria-hidden="true" />{label}</li>
          : <li key={value} className={styles.without}><MinusIcon aria-hidden="true" /><span className={styles.srOnly}>Not included: </span>{label}</li>)}
      </ul>}
      {(designed || start) && <dl className={styles.planFacts}>
        {designed && <div><dt>Picture design</dt><dd>{designFee ? cedis(designFee) : "We send you the price"}</dd></div>}
        {start && <div><dt>Starts</dt><dd>{moment(`${start}:00Z`)}</dd></div>}
        {end && <div><dt>Ends</dt><dd>{moment(end)}</dd></div>}
      </dl>}
    </aside>
  );
}
