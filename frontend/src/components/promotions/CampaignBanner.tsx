/**
 * CampaignBanner: a promotion campaign's banner: its picture behind a light shade, "Special promotion", the name, the
 * headline and a button. Module: storefront promotions. The shop (CampaignBanners.tsx, pages/Promotion.tsx) and the admin's
 * preview (pages/admin/promotions) draw this same banner, so the preview is what shoppers get.
 * Props: name, headline, banner (a picture's address or ""), ends ("Ends in 5 days"), page (the heading of the campaign's
 * own page: no button). The words size themselves to the banner's own width (promotions.css). No state, no requests.
 */
import { ArrowRight, Clock } from "lucide-react";
import { responsiveImage } from "../../utils/links";
import "../../pages/promotions.css";

interface CampaignBannerProps { name: string; headline: string; banner: string; ends?: string; page?: boolean }

export default function CampaignBanner({ name, headline, banner, ends, page = false }: CampaignBannerProps) {
  const Name = page ? "h1" : "span";
  return (
    <div className="promo-banner" data-page={page || undefined}>
      {banner
        ? <img {...responsiveImage(banner, 1600, page ? "(max-width: 1023px) 100vw, 80rem" : "(max-width: 1023px) 100vw, 40rem")} alt="" decoding="async" {...(page ? { fetchPriority: "high" as const } : { loading: "lazy" as const })} />
        : <span className="promo-banner-plain" aria-hidden="true" />}
      <div className="promo-banner-copy">
        <span className="promo-banner-label">Special promotion</span>
        <Name className="promo-banner-name">{name}</Name>
        {headline && <span className="promo-banner-headline">{headline}</span>}
        <span className="promo-banner-end">
          {!page && <span className="promo-banner-button">Shop the promotion <ArrowRight aria-hidden="true" /></span>}
          {ends && <span className="promo-banner-time"><Clock aria-hidden="true" /> {ends}</span>}
        </span>
      </div>
    </div>
  );
}
