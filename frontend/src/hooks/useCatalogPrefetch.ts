/**
 * useCatalogPrefetch: loads the product lists a shopper is likely to open next, so a category opens at once.
 * Module: hooks; used by layout/AppLayout.tsx (the storefront).
 *
 * - `paths` (the header's All Products, components/navbar/navConfig.ts) load in a quiet moment after the page has loaded
 *   (utils/lazyPage.ts whenIdle), unless the device asks to save data.
 * - Any link to /products or /category/... loads when the mouse rests on it (80 ms), a finger touches it, or the
 *   keyboard reaches it: the click usually lands after the list has arrived.
 * Each list is a small request (about 2 KB), made at most once every 30 seconds (utils/catalogCache.ts). It is the
 * same request the page makes (utils/catalogFilters.ts browseQuery), with a signed-in customer's saved sort, so it
 * waits until the session is known.
 */
import { useEffect } from "react";
import { productsApi } from "../frontApisRoute/products";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import { catalogCache } from "../utils/catalogCache";
import { browseQuery, catalogKey, catalogTarget } from "../utils/catalogFilters";
import { whenIdle } from "../utils/lazyPage";

const HOVER_MS = 80;
const savesData = () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

export function useCatalogPrefetch(paths: readonly string[]) {
  const { user, loading } = useCustomerAuth();
  const savedSort = user?.preferences?.productSort;
  const likely = paths.join(" ");

  useEffect(() => {
    if (loading) return;
    let active = true;
    const warm = (href: string) => {
      const target = active ? catalogTarget(href, window.location.origin) : null;
      if (!target) return;
      const { query } = browseQuery(target.params, { slug: target.slug, savedSort });
      catalogCache.prefetch(catalogKey(query), () => productsApi.list(query));
    };
    if (!savesData()) likely.split(" ").filter(Boolean).forEach((path) => whenIdle(() => warm(path)));

    let timer: ReturnType<typeof setTimeout> | undefined;
    const linkOf = (event: Event) => (event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null);
    const rest = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      clearTimeout(timer);
      const link = linkOf(event);
      if (link) timer = setTimeout(() => warm(link.href), HOVER_MS);
    };
    const reach = (event: Event) => { const link = linkOf(event); if (link) warm(link.href); };
    document.addEventListener("pointerover", rest, { passive: true });
    document.addEventListener("touchstart", reach, { passive: true });
    document.addEventListener("focusin", reach);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("pointerover", rest);
      document.removeEventListener("touchstart", reach);
      document.removeEventListener("focusin", reach);
    };
  }, [loading, savedSort, likely]);
}
