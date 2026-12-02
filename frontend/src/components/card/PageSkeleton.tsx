/**
 * Shown in the page area while a page's code downloads; the store header and footer stay in place.
 * Same shapes and colours as the product grid placeholders, so the page settles without a jump. A full screen of
 * height keeps the footer below the fold until the page is there.
 */
const PageSkeleton = () => (
  <div role="status" aria-label="Loading" className="store-container py-8 sm:py-10 min-h-dvh">
    <div className="h-9 w-56 max-w-full rounded-xl bg-white border border-app-border animate-pulse" aria-hidden="true" />
    <div className="mt-3 h-4 w-80 max-w-full rounded-lg bg-white border border-app-border animate-pulse" aria-hidden="true" />
    <div className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5" aria-hidden="true">
      {Array.from({ length: 8 }, (_, index) => <div key={index} className="aspect-[3/4] rounded-2xl bg-white border border-app-border animate-pulse" />)}
    </div>
  </div>
);

export default PageSkeleton;
