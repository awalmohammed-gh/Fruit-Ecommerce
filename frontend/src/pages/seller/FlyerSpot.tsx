/**
 * FlyerSpot: the place of the promotional flyer on the seller's Home page. Module: pages/seller. Parent: SellerOverview.tsx.
 * - The server decides whether this member gets the flyer and which buttons (GET .../boosts/summary); this shows it.
 * - × closes it on this device for this business, until GreenFarm publishes a changed flyer (a new version).
 * - While loading, a seller who saw it last time gets an empty space of the same height, so nothing jumps. The flyer
 *   itself is never kept in the browser: one that was switched off can't come back from there.
 * Props: slug, flyer (null: none), loading, path (builds workspace links). "Boost" opens the plans
 * for this store (/promote), and choosing one opens its questions on the Boosts page; "View" opens the Boosts page.
 */
import { useEffect, useRef, useState } from "react";
import BoostFlyer from "../../components/boosts/BoostFlyer";
import type { BoostFlyer as Flyer } from "../../frontApisRoute/boosts";
import { closedKey, flyerLink, heightKey, isClosed, savedHeight } from "../../utils/boostFlyer";

const read = (key: string) => { try { return window.localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string | null) => {
  try { if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value); } catch { /* private browsing: only for this visit */ }
};

export default function FlyerSpot({ slug, flyer, loading, path }: { slug: string; flyer: Flyer | null; loading: boolean; path: (to: string) => string }) {
  const [closed, setClosed] = useState(() => read(closedKey(slug)));
  const [space] = useState(() => savedHeight(read(heightKey(slug))));
  const box = useRef<HTMLDivElement>(null);
  const shown = !!flyer && !isClosed(closed, flyer.version);
  const waiting = loading && !flyer;
  useEffect(() => {
    if (!waiting) write(heightKey(slug), shown && box.current ? String(box.current.offsetHeight) : null);
  }, [waiting, shown, slug]);

  if (waiting) return space ? <div style={{ height: space }} aria-hidden="true" /> : null;
  if (!shown) return null;
  const close = () => { const version = String(flyer.version); write(closedKey(slug), version); setClosed(version); };
  return (
    <div ref={box}>
      <BoostFlyer flyer={flyer} hrefOf={(button) => flyerLink(button, slug, path("boosts"))} onClose={close} />
    </div>
  );
}
