/**
 * Promotional banners set in Admin → Settings → Promotional Banners. Module: components/landing.
 * BannerCard draws one banner (also the admin preview). PromoBanners shows every live banner for one placement on the
 * site; category banners show on their category, or on all categories when none is set.
 */
import { ArrowRight, Sparkles } from "lucide-react";
import * as m from "motion/react-m";
import ContentLink from "../common/ContentLink";
import { ease, fadeUp, revealOnScroll, stagger } from "../common/motion";
import { useSiteContent } from "../../hooks/useSiteContent";
import type { Placement, StoreBanner } from "../../frontApisRoute/content";
import { sizedImage } from "../../utils/links";

type BannerContent = Pick<StoreBanner, "badge" | "title" | "highlight" | "description" | "image" | "buttonText" | "buttonLink">;

// One promotional banner, as set in Admin → Settings → Promotional Banners. Also used for the admin preview.
export const BannerCard = ({ banner }: { banner: BannerContent }) => (
  <m.section aria-label={banner.title} className="relative overflow-hidden rounded-3xl bg-app-green" {...revealOnScroll} variants={fadeUp}>
    <div className={`grid items-center gap-4 p-6 sm:p-10 lg:p-12 ${banner.image ? "md:grid-cols-2" : ""}`}>
      <m.div variants={stagger(0.1, 0.2)} className="min-w-0">
        {banner.badge && <m.span variants={fadeUp} className="inline-flex items-center gap-2 text-ui-caption font-semibold text-green-200 mb-4"><Sparkles className="size-4" aria-hidden="true" />{banner.badge}</m.span>}
        <m.h2 variants={fadeUp} className="font-serif text-ui-section text-white leading-tight wrap-break-word">
          {banner.title}{banner.highlight && <><br /><span className="text-orange-300">{banner.highlight}</span></>}
        </m.h2>
        {banner.description && <m.p variants={fadeUp} className="text-ui-body text-white/75 max-w-md mt-4 leading-relaxed">{banner.description}</m.p>}
        {banner.buttonText && (
          <m.div variants={fadeUp} className="mt-6">
            <ContentLink to={banner.buttonLink} className="inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 bg-white text-app-green font-semibold text-ui-button hover:bg-orange-100">
              {banner.buttonText} <ArrowRight className="size-4" aria-hidden="true" />
            </ContentLink>
          </m.div>
        )}
      </m.div>
      {banner.image && (
        <div className="relative flex items-center justify-center py-4 md:py-0">
          <div className="absolute size-48 sm:size-64 rounded-full bg-white/5" aria-hidden="true" />
          {/* The picture slides in with the section (outer), then idles with a slight bob (inner). */}
          <m.div className="relative w-full max-w-64 sm:max-w-80" variants={{ hidden: { opacity: 0, x: 80 }, show: { opacity: 1, x: 0, transition: { duration: 0.9, ease, delay: 0.25 } } }}>
            <m.img src={sizedImage(banner.image, 640)} alt="" loading="lazy" decoding="async" className="w-full h-auto max-h-72 object-contain"
              animate={{ y: [0, -4, 0] }} transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut", delay: 1.2 }} />
          </m.div>
        </div>
      )}
    </div>
  </m.section>
);

// Every live banner for one spot on the site. Category banners show on their category (or on all, if none is set).
const PromoBanners = ({ placement, category = "", className = "", exclude }: {
  placement: Placement;
  category?: string;
  className?: string;
  exclude?: (banner: StoreBanner) => boolean;
}) => {
  const { data } = useSiteContent();
  const banners = (data?.banners ?? []).filter((banner) =>
    banner.placement === placement &&
    (placement !== "category" || !banner.category || banner.category === category) &&
    !exclude?.(banner),
  );
  if (banners.length === 0) return null;
  return <div className={`space-y-6 ${className}`}>{banners.map((banner) => <BannerCard key={banner._id} banner={banner} />)}</div>;
};
export default PromoBanners;
