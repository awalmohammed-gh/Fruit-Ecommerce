/**
 * FaviconManager: puts the favicon saved in Admin → Storefront → Search & sharing in the browser tab on every page, and
 * the built-in icon until it is known or when none is saved. Module: components/seo; rendered once in App. Renders
 * nothing. Hooks: useSiteContent (refetched after the admin saves, so a new icon shows straight away).
 */
import { useEffect } from "react";
import { useSiteContent } from "../../hooks/useSiteContent";
import { sizedImage } from "../../utils/links";

// The built-in icon from index.html: shown until the saved favicon is known, and whenever none is saved.
const FALLBACK = "/favicon.png";
// The saved icon at the size a tab needs. Browsers fetch it with high priority, so a full-size upload (one was 790 KB)
// held up the page's own pictures. PNG rather than the automatic format: every browser shows a PNG icon.
const tabIcon = (url: string) => sizedImage(url, 96).replace("f_auto", "f_png");

// Puts the favicon saved in Admin → Storefront → Search & sharing in the browser tab, on every page.
// Each page load asks the backend for the site settings once; the built-in icon shows until they arrive.
// After the admin saves, the settings are fetched again, so the new icon appears straight away.
export default function FaviconManager() {
  const { data } = useSiteContent();
  const saved = data?.seo?.favicon;
  const href = saved ? tabIcon(saved) : FALLBACK;
  useEffect(() => {
    const current = document.head.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (current?.getAttribute("href") === href) return;
    // A new element rather than a new href: some browsers only notice a favicon change that way.
    const link = document.createElement("link");
    link.rel = "icon";
    link.href = href;
    // The fallback is a PNG; a saved favicon can be any image type, which the browser works out itself.
    if (href === FALLBACK) link.type = "image/png";
    if (current) current.replaceWith(link);
    else document.head.appendChild(link);
  }, [href]);
  return null;
}
