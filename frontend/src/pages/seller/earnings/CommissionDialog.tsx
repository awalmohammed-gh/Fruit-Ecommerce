/**
 * "GreenFarm's commission": the percentages that count for this seller, now and after an announced change.
 * Module: pages/seller/earnings. Parent: SellerEarnings. Props: slug, onClose.
 * API: GET /vendors/:slug/commission, the same percentages the product form and checkout use.
 */
import Modal from "../../../components/admin/Modal";
import { ErrorState, LoadingState } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import { earningsApi } from "../../../frontApisRoute/earnings";
import { useResource } from "../../../hooks/useResource";
import { storefrontCategories } from "../../../utils/categoryPhotos";
import { percentText } from "../../../utils/commission";
import { stepsIn } from "../../../utils/commissionRanges";
import { placesOf, type CommissionInfo } from "../../../utils/sellerCommission";
import { rangeText } from "../../admin/finance/commission/ruleText";
import { date } from "../../admin/lib/format";
import styles from "./earnings.module.css";

type Rates = Pick<CommissionInfo, "normal" | "categories" | "product">;

function Percentages({ title, rates }: { title: string; rates: Rates }) {
  const own = storefrontCategories().filter(({ slug }) => rates.categories[slug]);
  const rows = [...own, { slug: "", name: own.length ? "All other categories" : "All products" }];
  return (
    <section className={styles.rates}>
      <h3>{title}</h3>
      <dl>
        {rows.map(({ slug, name }) => {
          const steps = stepsIn(placesOf(rates, slug, null));
          return <div key={slug}><dt>{name}</dt><dd>{steps.map((step) => <span key={step.from}><strong>{percentText(step.rate)}</strong>{steps.length > 1 && ` ${rangeText(step)}`}</span>)}</dd></div>;
        })}
      </dl>
    </section>
  );
}

export default function CommissionDialog({ slug, onClose }: { slug: string; onClose: () => void }) {
  const { data, error, reload } = useResource(`seller-commission:${slug}:all`, () => earningsApi.commission(slug), slug);
  return (
    <Modal open onClose={onClose} title="GreenFarm's commission" description="What GreenFarm keeps of your price on each sale. Delivery fees and tax are never part of it."
      footer={<button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose}>Close</button>}>
      {!data ? error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading the percentages" />
        : !data.startsAt ? <p className={ui.hint}>GreenFarm keeps nothing of your sales now.</p> : <>
          <Percentages title={data.on ? "Now" : `From ${date(data.startsAt)}`} rates={data} />
          {data.upcoming.map((rates) => <Percentages key={rates.from} title={`From ${date(rates.from)}`} rates={rates} />)}
          <p className={ui.hint}>A product can have its own percentage. Open the product to see exactly what you receive. An order keeps the percentage it was placed with.</p>
        </>}
    </Modal>
  );
}
