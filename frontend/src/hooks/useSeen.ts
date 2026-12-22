/**
 * useSeen: calls `onSeen` once at least half of an element has been on the screen for a second without a break, while
 * the tab is open in front. Module: hooks; used by components/brands/BrandAdvert.tsx.
 * `ready` false (e.g. its picture hasn't loaded) waits. onSeen may be called again after a remount: it must not mind.
 */
import { useEffect, useRef, type RefObject } from "react";

const SECOND = 1000;

export function useSeen(element: RefObject<Element | null>, ready: boolean, onSeen: () => void) {
  const latest = useRef(onSeen);
  useEffect(() => { latest.current = onSeen; });
  useEffect(() => {
    if (!ready || !element.current) return;
    let timer = 0, visible = false;
    const start = () => {
      window.clearTimeout(timer);
      if (visible && !document.hidden) timer = window.setTimeout(() => { stop(); latest.current(); }, SECOND);
    };
    const watcher = new IntersectionObserver((entries) => { visible = entries.at(-1)!.intersectionRatio >= 0.5; start(); }, { threshold: 0.5 });
    const stop = () => { window.clearTimeout(timer); watcher.disconnect(); document.removeEventListener("visibilitychange", start); };
    watcher.observe(element.current);
    document.addEventListener("visibilitychange", start);
    return stop;
  }, [element, ready]);
}
