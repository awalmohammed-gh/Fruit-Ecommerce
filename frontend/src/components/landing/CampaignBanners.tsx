/**
 * Running promotion campaigns as a row of banner cards (Phase 10 step 5). Feature: storefront promotions.
 * Used by the home page (under the categories) and the deals page (above the offers). Reusable: drop it anywhere in
 * the storefront; it renders nothing while no campaign is running, so pages look as before.
 * Props: id (heading ID and cache key) and title (the section heading).
 * Hooks: useResource (promotionsApi.running, one small request the CDN may cache for a minute). It loads straight
 * away rather than near the viewport: the section is hidden until campaigns arrive, and a hidden element never comes
 * into view. Loading: nothing is drawn until the list arrives. Error and empty: the section is left out entirely,
 * because campaigns are extra and the rest of the page already has offers. Banner pictures load lazily.
 * Security: shows only what GET /api/content/promotions returns (running campaigns, public fields).
 */
import { Link } from "react-router-dom";
import { ArrowRight, Megaphone } from "lucide-react";
import { promotionsApi } from "../../frontApisRoute/promotions";
import { useResource } from "../../hooks/useResource";
import { promotionPath, sizedImage } from "../../utils/links";
import { endsText } from "../../utils/promotions";
import "../../pages/promotions.css";

export default function CampaignBanners({ id, title }: { id: string; title: string }) {
  const { data } = useResource("running-campaigns", promotionsApi.running);
  const campaigns = data?.campaigns ?? [];
  return (
    <section className="promo-campaigns" aria-labelledby={`${id}-heading`} hidden={!campaigns.length}>
      <h2 id={`${id}-heading`} className="promo-campaigns-title"><Megaphone aria-hidden="true" /> {title}</h2>
      <ul className="promo-campaign-list" data-count={Math.min(campaigns.length, 3)}>
        {campaigns.map((campaign) => (
          <li key={campaign.slug}>
            <Link to={promotionPath(campaign.slug)} className="promo-campaign-card">
              {campaign.banner && <img src={sizedImage(campaign.banner, 960)} alt="" loading="lazy" decoding="async" />}
              <span className="promo-campaign-shade" aria-hidden="true" />
              <span className="promo-campaign-copy">
                <span className="promo-campaign-ends">{endsText(campaign.endsAt)}</span>
                <span className="promo-campaign-name">{campaign.name}</span>
                {campaign.headline && <span className="promo-campaign-headline">{campaign.headline}</span>}
                <span className="promo-campaign-cta">Shop the offers <ArrowRight aria-hidden="true" /></span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
