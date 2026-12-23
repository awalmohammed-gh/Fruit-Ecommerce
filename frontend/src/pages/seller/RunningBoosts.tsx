/**
 * RunningBoosts: the seller's boosts that run now, as cards: how long is left, the dates, what was paid, and a warning
 * when shoppers can't see it (out of stock, or the row is hidden). A payment GreenFarm is checking has a card too.
 * Module: pages/seller. Parent: SellerBoosts.tsx. Words: utils/boostHistory.ts.
 * Props: data (the page's), boosts (running or being checked), onOver (one has just ended: load the page again).
 * No requests. The time left is counted again every minute from the end the server set.
 */
import { useEffect, useState } from "react";
import { StoreIcon } from "lucide-react";
import Badge from "../../components/admin/Badge";
import Thumb from "../../components/admin/Thumb";
import ui from "../../components/admin/ui.module.css";
import { advertName, BOOST_STATUS, type ProductBoost, type SellerBoosts } from "../../frontApisRoute/boosts";
import { notShownNow, timeLeft, timeUsed } from "../../utils/boostHistory";
import { BOOST_PLACE } from "../../utils/boostPackages";
import { date, money, plural } from "../admin/lib/format";
import styles from "./SellerBoosts.module.css";

const MINUTE = 60_000;

export default function RunningBoosts({ data, boosts, onOver }: { data: SellerBoosts; boosts: ProductBoost[]; onOver: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (document.visibilityState === "visible" && boosts.some((boost) => boost.status === "active" && boost.endsAt && new Date(boost.endsAt).getTime() <= time)) onOver();
    }, MINUTE);
    return () => window.clearInterval(timer);
  }, [boosts, onOver]);

  return (
    <section className={styles.plans} aria-labelledby="boosts-running">
      <h2 id="boosts-running" className={styles.plansTitle}>Running now</h2>
      <ul className={styles.running}>
        {boosts.map((boost) => {
          const hidden = boost.status === "active" ? notShownNow(data, boost) : "";
          const image = data.products.find((product) => product._id === boost.product)?.image ?? "";
          return (
            <li key={boost._id} className={styles.runningCard}>
              <div className={styles.runningTop}>
                {boost.kind === "store" ? <span className={styles.kindIcon} aria-hidden="true"><StoreIcon /></span> : <Thumb src={image} />}
                <div className={styles.runningName}>
                  <h3>{advertName(boost)}</h3>
                  <span>{boost.kind === "store" ? "Store Boost" : "Product Boost"} · {boost.package.name}</span>
                </div>
                <Badge tone={BOOST_STATUS[boost.status].tone}>{BOOST_STATUS[boost.status].label}</Badge>
              </div>
              {boost.status === "active" && boost.startsAt && boost.endsAt ? <>
                <div className={styles.left}>
                  <strong>{timeLeft(boost.endsAt, now)}</strong>
                  <span>of {plural(boost.package.days, "day")}</span>
                </div>
                {/* The words above say the same, so the bar is only a picture of it. */}
                <div className={styles.bar} aria-hidden="true"><span style={{ width: `${timeUsed(boost.startsAt, boost.endsAt, now)}%` }} /></div>
                <dl className={styles.runningFacts}>
                  <div><dt>Started</dt><dd>{date(boost.startsAt, true)}</dd></div>
                  <div><dt>Ends</dt><dd>{date(boost.endsAt, true)}</dd></div>
                  <div><dt>Shown in</dt><dd>{BOOST_PLACE[boost.kind]}</dd></div>
                  <div><dt>Paid</dt><dd>{money(boost.package.price)}</dd></div>
                </dl>
                {hidden && <p className={styles.hidden}>{hidden} Its days keep counting.</p>}
              </> : <p className={ui.hint} style={{ margin: 0 }}>GreenFarm is checking this payment of {money(boost.package.price)}. We will tell you when the boost starts.</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
