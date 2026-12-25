/**
 * BrandInvite: the home page's banner that invites businesses to advertise, right below the popular products (the
 * owner's choice). Module: components/landing. An example brand moves through the three places it can stand in
 * (components/brands/StoreStage.tsx); the button opens /promote-your-brand, which explains it before the request form.
 * The example store and its pictures load only when the banner comes near the screen; its space is kept, so nothing jumps.
 * Phones don't show it (BrandInvite.module.css); there "Advertise Your Brand" in the What we offer row leads to the page.
 * Staff can hide it everywhere in Admin → Settings → Homepage sections ("brandInvite").
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { usePlaceTour } from "../../hooks/usePlaceTour";
import { shownName } from "../../utils/brandTour";
import PlaceButtons from "../brands/PlaceButtons";
import StoreStage from "../brands/StoreStage";
import styles from "./BrandInvite.module.css";

export default function BrandInvite() {
  const section = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  const { place, moving, choose } = usePlaceTour(section);
  useEffect(() => {
    if (near || !section.current) return;
    const watcher = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) setNear(true); }, { rootMargin: "500px" });
    watcher.observe(section.current);
    return () => watcher.disconnect();
  }, [near]);

  return (
    <section ref={section} id="your-brand" className={styles.invite} aria-labelledby="your-brand-heading">
      <div className={styles.words}>
        <h2 id="your-brand-heading">Advertise your brand on GreenFarm</h2>
        <p>People see it while they shop for food. Send us your picture, or let us design it for you.</p>
        <PlaceButtons place={place} moving={moving} onChoose={choose} />
        <Link to="/promote-your-brand" className={styles.go}>See how your brand will look<ArrowRight aria-hidden="true" /></Link>
      </div>
      {/* The picture opens the page too; the keyboard and screen readers have the button above. */}
      <Link to="/promote-your-brand" className={styles.stage} tabIndex={-1} aria-hidden="true" draggable={false}>
        {near && <StoreStage place={place} name={shownName("")} />}
      </Link>
    </section>
  );
}
