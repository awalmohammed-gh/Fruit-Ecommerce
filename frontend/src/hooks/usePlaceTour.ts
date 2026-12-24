/**
 * usePlaceTour: moves the example store (components/brands/StoreStage.tsx) from place to place by itself. Module: hooks.
 * Used by the home page's BrandInvite and the page for brands (pages/promoteBrand/BrandLanding.tsx).
 *
 * It starts when at least a third of `area` is on the screen, and waits while it is off the screen, the tab is hidden or
 * the keyboard is on something in it. Choosing a place stops it for good, so nothing moves under someone who is looking.
 * On devices that ask for less motion it never runs: the first place is simply shown.
 * Returns the place now (null: the plain store, before the start), whether it is moving by itself, and choose().
 */
import { useEffect, useState, type RefObject } from "react";
import type { BrandPlace } from "../frontApisRoute/brands";
import { nextPlace, TOUR } from "../utils/brandTour";

/** How long each place is shown; the line under the place's button fills in the same time (PlaceButtons.module.css). */
const STAY_MS = 4800, START_MS = 600;

export function usePlaceTour(area: RefObject<HTMLElement | null>) {
  const [calm] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [place, setPlace] = useState<BrandPlace | null>(calm ? TOUR[0]! : null);
  const [chosen, setChosen] = useState(calm);

  useEffect(() => {
    const element = area.current;
    if (chosen || !element) return;
    let timer = 0, visible = false;
    const plan = (wait: number) => {
      window.clearTimeout(timer);
      if (visible) timer = window.setTimeout(step, wait);
    };
    const step = () => {
      if (!document.hidden && !element.querySelector(":focus-visible")) setPlace(nextPlace);
      plan(STAY_MS);
    };
    const watcher = new IntersectionObserver((entries) => {
      const now = entries.at(-1)!.isIntersecting;
      if (now === visible) return;
      visible = now;
      plan(START_MS);
    }, { threshold: 0.3 });
    watcher.observe(element);
    return () => { window.clearTimeout(timer); watcher.disconnect(); };
  }, [area, chosen]);

  return { place, moving: !chosen && place !== null, choose: (next: BrandPlace) => { setChosen(true); setPlace(next); } };
}
