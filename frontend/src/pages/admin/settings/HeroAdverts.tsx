/**
 * HeroAdverts: the brand adverts that share the hero now or soon, so the editor shows everything shoppers see there.
 * Module: pages/admin/settings. Parent: HeroSettings.tsx. No props. Display only: adverts are made, paid for and stopped on
 * Marketing → Brand Advertising. API: brandsApi.campaigns.
 */
import { Link } from "react-router-dom";
import { BuildingIcon } from "lucide-react";
import Badge from "../../../components/admin/Badge";
import Panel from "../../../components/admin/Panel";
import { ErrorState, LoadingState } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import { brandsApi, CAMPAIGN_STATE } from "../../../frontApisRoute/brands";
import { useResource } from "../../../hooks/useResource";
import { sizedImage } from "../../../utils/links";
import { date } from "../lib/format";
import { heroAdverts } from "../lib/settingsPages";
import s from "./settings.module.css";

export default function HeroAdverts() {
  const { data, error, reload } = useResource("admin-brand-campaigns", brandsApi.campaigns);
  const adverts = heroAdverts(data?.campaigns ?? []);
  return (
    <Panel icon={BuildingIcon} id="hero-adverts" title="Brand adverts in the hero"
      description="A paid advert shows as the second slide, marked Advertisement. Several take turns, one for each visit.">
      {error && !data ? <ErrorState message={error} onRetry={reload} />
        : !data ? <LoadingState label="Loading brand adverts" />
          : adverts.length === 0 ? <p className={ui.hint}>None now or coming up. To show a brand here, choose “Home page banner” when you make its advert.</p>
            : (
              <ul className={s.adverts}>
                {adverts.map((advert) => (
                  <li key={advert._id}>
                    <img src={sizedImage(advert.wideImage, 160)} alt="" className={s.slideThumb} width={64} height={36} decoding="async" />
                    <span className={s.slideText}><strong>{advert.brand.name}</strong><span>{date(advert.startsAt)} to {date(advert.endsAt)}</span></span>
                    <Badge tone={CAMPAIGN_STATE[advert.state].tone}>{CAMPAIGN_STATE[advert.state].label}</Badge>
                  </li>
                ))}
              </ul>
            )}
      <Link to="/admin/marketplace/brands" className={`${ui.button} ${ui.secondary} ${ui.small} ${s.advertsLink}`}>Open Brand Advertising</Link>
    </Panel>
  );
}
