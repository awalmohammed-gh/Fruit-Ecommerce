/**
 * PartnerCallout: the home page banner recruiting delivery partners, set in Admin → Storefront → Announcements.
 * PartnerCalloutView is the banner itself, shared with the admin preview. Module: components/landing.
 * On the home page (pages/home.css) the photo is beside the text, or above it on phones.
 */
import { ArrowRight, Bike, CircleCheck } from "lucide-react";
import ContentLink from "../common/ContentLink";
import { useSiteContent } from "../../hooks/useSiteContent";
import type { Advert } from "../../frontApisRoute/content";
import { responsiveImage } from "../../utils/links";

const defaultPartner: Advert = {
  active: true,
  label: "Delivery partners",
  title: "Become a delivery partner",
  description: "Help GreenFarm deliver fresh groceries to homes across Ghana.",
  points: [],
  ctaText: "Apply to deliver",
  ctaLink: "/delivery-partner/apply",
  image: "",
};

// The storefront and admin preview both render the saved recruitment banner with this view.
export function PartnerCalloutView({ ad }: { ad: Advert }) {
  // The photo is cropped to fill its space, so it is drawn wider than that space: about three times its height.
  const photo = responsiveImage(ad.image || "/content/delivery-banner.jpg", 960, "(max-width: 767px) 39rem, 43rem");

  return (
    <section id="delivery-partner-banner" aria-labelledby="partner-heading"
      className="grid overflow-hidden rounded-2xl bg-app-green text-white md:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
      <div className="min-w-0 p-5 sm:p-7 lg:p-8">
        {ad.label && (
          <p className="mb-2 inline-flex items-center gap-2 text-ui-caption font-semibold text-orange-200">
            <Bike size={16} className="shrink-0" aria-hidden="true" /> {ad.label}
          </p>
        )}
        <h2 id="partner-heading" className="wrap-anywhere font-serif text-ui-section">{ad.title}</h2>
        {ad.description && <p className="mt-2 max-w-xl wrap-anywhere text-ui-body text-white/85">{ad.description}</p>}
        {ad.points.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-ui-caption text-white/90">
            {ad.points.map((point) => (
              <li key={point} className="flex min-w-0 items-center gap-2 wrap-anywhere">
                <CircleCheck size={15} className="shrink-0 text-orange-200" aria-hidden="true" /> {point}
              </li>
            ))}
          </ul>
        )}
        {ad.ctaText && (
          <ContentLink to={ad.ctaLink}
            className="mt-4 inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg bg-orange-300 px-4 py-2.5 text-ui-button font-semibold text-app-green hover:bg-orange-200">
            <span className="wrap-anywhere">{ad.ctaText}</span>
            <ArrowRight size={16} className="shrink-0" aria-hidden="true" />
          </ContentLink>
        )}
      </div>
      <div className="relative min-h-36 sm:min-h-48">
        <img {...photo} alt="" loading="lazy" decoding="async" width={960} height={320}
          className="absolute inset-0 size-full object-cover object-right" />
      </div>
    </section>
  );
}

export default function PartnerCallout() {
  const { data, error } = useSiteContent();
  const ad = data ? data.ads.partner : error ? defaultPartner : null;
  return ad?.active ? <PartnerCalloutView ad={ad} /> : null;
}
