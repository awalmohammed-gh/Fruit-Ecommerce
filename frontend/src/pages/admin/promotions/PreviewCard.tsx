/**
 * PreviewCard: "Campaign preview" beside the list: up to three of the campaigns in it as shoppers see them, or three
 * example designs before there are any (labelled as examples). Module: pages/admin/promotions. The dots choose one; the
 * button opens it: a live campaign's own page, otherwise the deals page. State: which one is shown.
 */
import { useState } from "react";
import { ExternalLinkIcon } from "lucide-react";
import type { CampaignRow, CampaignState } from "../../../frontApisRoute/promotions";
import { promotionPath } from "../../../utils/links";
import { endsText } from "../../../utils/promotions";
import { STATE_NAMES } from "../lib/promotionPage";
import ui from "../../../components/admin/ui.module.css";
import StoreFrame from "./StoreFrame";
import styles from "./promotions.module.css";

const EXAMPLES = [
  { name: "Farm Fresh Deals", headline: "Enjoy discounted fresh produce from our trusted sellers.", banner: "/content/offers-fresh.jpg" },
  { name: "Weekend Basket", headline: "Fill your basket for the week and pay less for it.", banner: "/content/offers-hero.jpg" },
  { name: "Pantry Savers", headline: "Rice, oil, eggs and bread at lower prices.", banner: "/content/offers-pantry.jpg" },
];

const STATES: CampaignState[] = ["running", "scheduled", "draft", "ended"];

export default function PreviewCard({ campaigns }: { campaigns: CampaignRow[] }) {
  const [chosen, setChosen] = useState(0);
  // What shoppers see now comes first.
  const real = STATES.flatMap((state) => campaigns.filter((campaign) => campaign.state === state)).slice(0, 3), shown = real.length ? real : EXAMPLES;
  const at = Math.min(chosen, shown.length - 1), current = shown[at]!;
  const campaign = real[at], live = campaign?.state === "running";
  return (
    <section className={styles.card} aria-labelledby="campaign-preview">
      <header className={styles.cardHead}>
        <h2 id="campaign-preview">Campaign preview</h2>
        <a className={ui.iconButton} href={live ? promotionPath(campaign.slug) : "/deals"} target="_blank" rel="noreferrer" aria-label={live ? `Open ${campaign.name} in the store` : "Open the deals page"}><ExternalLinkIcon aria-hidden="true" /></a>
      </header>
      <StoreFrame name={current.name} headline={current.headline} banner={current.banner} {...(live && { ends: endsText(campaign.endsAt) })} />
      <div className={styles.dots}>
        {shown.length > 1 && shown.map((entry, index) => (
          <button key={`${entry.name}-${index}`} type="button" aria-label={`Show ${entry.name}`} aria-current={index === at || undefined} onClick={() => setChosen(index)} />
        ))}
      </div>
      <p className={styles.previewNote}>{campaign ? `${campaign.name} · ${STATE_NAMES[campaign.state]}` : "An example of how a campaign can look."}</p>
    </section>
  );
}
