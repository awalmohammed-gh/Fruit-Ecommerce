/**
 * Running promotion campaigns as a row of banners (Phase 10 step 5). Feature: storefront promotions.
 * Used by the home page and the deals page, each with the campaigns chosen for it. It draws nothing while no campaign
 * runs there, so the pages look as before.
 * Props: place (home or deals) and title (the section heading).
 * Hooks: useResource (promotionsApi.running, one small request the CDN may keep for a minute). It loads straight away
 * rather than near the screen: the section is hidden until campaigns arrive, and a hidden element never comes into view.
 * Loading, error and empty: the section is left out, because campaigns are extra.
 * Each banner is counted when seen and when opened (hooks/useCampaignCount.ts).
 * Security: shows only what GET /api/content/promotions returns (running campaigns, public fields).
 */
import { useRef } from "react";
import { Link } from "react-router-dom";
import { Megaphone } from "lucide-react";
import { promotionsApi, type CampaignPlace, type PublicCampaign } from "../../frontApisRoute/promotions";
import { useCampaignCount } from "../../hooks/useCampaignCount";
import { useResource } from "../../hooks/useResource";
import { useSeen } from "../../hooks/useSeen";
import { promotionPath } from "../../utils/links";
import { endsText } from "../../utils/promotions";
import CampaignBanner from "./CampaignBanner";
import "../../pages/promotions.css";

function CountedBanner({ campaign }: { campaign: PublicCampaign }) {
  const box = useRef<HTMLLIElement>(null);
  const count = useCampaignCount(campaign.slug);
  useSeen(box, true, () => count("seen"));
  return (
    <li ref={box}>
      {/* The mouse wheel's button opens it in a new tab. */}
      <Link to={promotionPath(campaign.slug)} className="promo-campaign-card" onClick={() => count("opened")} onAuxClick={(event) => { if (event.button === 1) count("opened"); }}>
        <CampaignBanner name={campaign.name} headline={campaign.headline} banner={campaign.banner} ends={endsText(campaign.endsAt)} />
      </Link>
    </li>
  );
}

export default function CampaignBanners({ place, title }: { place: CampaignPlace; title: string }) {
  const { data } = useResource(`running-campaigns:${place}`, () => promotionsApi.running(place));
  const campaigns = data?.campaigns ?? [], id = `${place}-campaigns-heading`;
  return (
    <section className="promo-campaigns" aria-labelledby={id} hidden={!campaigns.length}>
      <h2 id={id} className="promo-campaigns-title"><Megaphone aria-hidden="true" /> {title}</h2>
      <ul className="promo-campaign-list" data-count={Math.min(campaigns.length, 3)}>
        {campaigns.map((campaign) => <CountedBanner key={campaign.slug} campaign={campaign} />)}
      </ul>
    </section>
  );
}
