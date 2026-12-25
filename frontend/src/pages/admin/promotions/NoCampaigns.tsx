/**
 * NoCampaigns: the Promotions page before the first campaign: a drawing, what a campaign is, the two ways on, and how it
 * works. Module: pages/admin/promotions. No state, no requests.
 */
import { PlayIcon, PlusIcon } from "lucide-react";
import ui from "../../../components/admin/ui.module.css";
import HowItWorks from "./HowItWorks";
import PromotionArt from "./PromotionArt";
import styles from "./promotions.module.css";

export default function NoCampaigns({ onCreate, onLearn }: { onCreate: () => void; onLearn: () => void }) {
  return (
    <section className={`${styles.card} ${styles.empty}`} aria-labelledby="first-campaign">
      <PromotionArt className={styles.art} />
      <h2 id="first-campaign">Create your first campaign</h2>
      <p>Campaigns group already-discounted products under one banner and landing page, making it easier for shoppers to discover deals and shop from participating sellers.</p>
      <div className={styles.emptyActions}>
        <button type="button" className={`${ui.button} ${ui.primary}`} onClick={onCreate}><PlusIcon aria-hidden="true" /> Create campaign</button>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onLearn}><PlayIcon aria-hidden="true" /> Learn how promotions work</button>
      </div>
      <HowItWorks />
    </section>
  );
}
