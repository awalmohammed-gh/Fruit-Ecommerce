/**
 * BoostPromo: the running boosts on the seller's Home page. Module: pages/seller. Parent: SellerOverview.tsx, for a
 * business that can sell now and a member who may see its products.
 * Up to two, the one ending first on top, with the time left and how often shoppers saw and opened it, and a button to
 * the Boosts page. In its last day it says what happens then. Nothing while none is running: inviting sellers to boost
 * is the flyer's work (FlyerSpot.tsx).
 * Props: data (GET /api/vendors/:slug/boosts/summary, loaded by the parent), path (builds workspace links).
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { MegaphoneIcon } from "lucide-react";
import ui from "../../components/admin/ui.module.css";
import { advertName, type BoostSummary } from "../../frontApisRoute/boosts";
import { number } from "../../utils/boostCounts";
import { timeLeft, timeUsed } from "../../utils/boostHistory";
import { endsSoon } from "../../utils/boostPromo";
import styles from "./BoostPromo.module.css";

const MINUTE = 60_000;

export default function BoostPromo({ data, path }: { data: BoostSummary; path: (to: string) => string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), MINUTE);
    return () => window.clearInterval(timer);
  }, []);

  // One that ends while the page is open leaves the card.
  const running = data.running.filter((boost) => new Date(boost.endsAt).getTime() > now);
  if (!running.length) return null;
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
