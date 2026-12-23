/**
 * BoostPromo: the boost card on the seller's Home page. Module: pages/seller. Parent: SellerOverview.tsx, for a business
 * that can sell now and a member who may see its products.
 * - With boosts running: up to two, the one ending first on top, with the time left and how often shoppers saw and opened
 *   it, and a button to the Boosts page. In its last day it says what happens then.
 * - With none running: an invitation to boost a product or the store, only for the owner (only the owner can pay) and only
 *   for what can really be bought now. Closing it hides it for 14 days on this device (utils/boostPromo.ts).
 * - Otherwise nothing, also while loading or when the request fails: the Home page never waits for it.
 * Props: seller, path (builds workspace links). API: GET /api/vendors/:slug/boosts/summary.
 * Security: display only. The server checks the member again, here and when buying.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { MegaphoneIcon, StoreIcon, XIcon } from "lucide-react";
import ui from "../../components/admin/ui.module.css";
import { advertName, boostsApi } from "../../frontApisRoute/boosts";
import type { Seller } from "../../frontApisRoute/vendors";
import { useResource } from "../../hooks/useResource";
import { number } from "../../utils/boostCounts";
import { timeLeft, timeUsed } from "../../utils/boostHistory";
import { endsSoon, hideKey, inviteHidden } from "../../utils/boostPromo";
import styles from "./BoostPromo.module.css";

const MINUTE = 60_000;
function closedBefore(slug: string) {
  try { return inviteHidden(window.localStorage.getItem(hideKey(slug)), Date.now()); } catch { return false; }
}

export default function BoostPromo({ seller, path }: { seller: Seller; path: (to: string) => string }) {
  const [closed, setClosed] = useState(() => closedBefore(seller.slug));
  const [now, setNow] = useState(() => Date.now());
  const { data } = useResource(`seller-boost-summary:${seller.slug}`, () => boostsApi.summary(seller.slug), seller.slug);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), MINUTE);
    return () => window.clearInterval(timer);
  }, []);
  if (!data) return null;

  // One that ends while the page is open leaves the card.
  const running = data.running.filter((boost) => new Date(boost.endsAt).getTime() > now);
  if (running.length) {
    const more = data.runningCount - data.running.length;
    return (
      <section className={styles.card} aria-labelledby="boost-card">
        <div className={styles.head}>
          <span className={styles.icon} aria-hidden="true"><MegaphoneIcon /></span>
          <h2 id="boost-card" className={styles.title}>{running.length + more === 1 ? "Your boost is running" : `Your ${running.length + more} boosts are running`}</h2>
          <Link to={path("boosts")} className={`${ui.button} ${ui.secondary} ${ui.small} ${styles.view}`}>View campaign</Link>
        </div>
        <ul className={styles.running}>
          {running.map((boost) => (
            <li key={boost._id}>
              <div className={styles.row}>
                <span className={styles.name}><strong>{advertName(boost)}</strong><span>{boost.kind === "store" ? "Store Boost" : "Product Boost"} · {boost.package.name}</span></span>
                <strong className={styles.left} data-soon={endsSoon(boost.endsAt, now) || undefined}>{timeLeft(boost.endsAt, now)}</strong>
              </div>
              <div className={styles.bar} aria-hidden="true"><span style={{ width: `${timeUsed(boost.startsAt, boost.endsAt, now)}%` }} /></div>
              <p className={styles.note}>
                {boost.results ? <>Seen <b>{number(boost.results.views)}</b> · Opened <b>{number(boost.results.clicks)}</b></> : "Views aren't counted for this boost."}
                {endsSoon(boost.endsAt, now) && " · It doesn't renew by itself. You can boost again when it is over."}
              </p>
            </li>
          ))}
        </ul>
        {more > 0 && <p className={styles.note}>And {more} more on the Boosts page.</p>}
      </section>
    );
  }

  const { product, store } = data.canBoost;
  if (closed || !seller.permissions.includes("payouts:write") || (!product && !store)) return null;
  const close = () => {
    try { window.localStorage.setItem(hideKey(seller.slug), String(Date.now())); } catch { /* closed for this visit only */ }
    setClosed(true);
  };
  return (
    <section className={`${styles.card} ${styles.invite}`} aria-labelledby="boost-card">
      <span className={styles.icon} aria-hidden="true"><MegaphoneIcon /></span>
      <div className={styles.text}>
        <h2 id="boost-card" className={styles.title}>Get More Visibility for Your Products and Store</h2>
        <p>Promote your best products or your entire store with GreenFarm Boosts and reach more shoppers.</p>
      </div>
      <div className={styles.actions}>
        {product && <Link to={path("boosts")} className={`${ui.button} ${ui.primary}`}><MegaphoneIcon size={16} aria-hidden /> Boost a Product</Link>}
        {store && <Link to={`${path("boosts")}?type=store`} className={`${ui.button} ${product ? ui.secondary : ui.primary}`}><StoreIcon size={16} aria-hidden /> Boost My Store</Link>}
      </div>
      <button type="button" className={`${ui.iconButton} ${styles.close}`} aria-label="Hide this for 14 days" title="Hide this for 14 days" onClick={close}><XIcon aria-hidden /></button>
    </section>
  );
}
