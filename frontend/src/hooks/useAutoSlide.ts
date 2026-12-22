/**
 * useAutoSlide: moves a sideways-scrolling row by one item every few seconds, without ever fighting the shopper.
 * Module: hooks; used by components/landing/StoreOffers.tsx. The row is an ordinary scrolling list, so swiping, the
 * trackpad and the keyboard always work; the timer only asks it to scroll on.
 *
 * It waits while a finger or button is down, the mouse rests on the row, something in it has keyboard focus, the row is
 * off screen or the tab is hidden, and for REST_MS after the shopper last moved it (a swipe's glide included).
 * It never runs when `on` is false or the device asks for less motion.
 */
import { useEffect, type RefObject } from "react";
import { nextStop, type Direction } from "../utils/autoSlide";

const REST_MS = 5000;

export function useAutoSlide(row: RefObject<HTMLElement | null>, on: boolean, seconds: number) {
  useEffect(() => {
    const list = row.current;
    if (!on || !list) return;
    // The row and the arrow buttons beside it: using either makes the timer wait.
    const area = list.parentElement ?? list;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let direction: Direction = 1, held = false, hovered = false, visible = false, restUntil = 0;
    const touched = () => { restUntil = performance.now() + REST_MS; };
    const hold = () => { held = true; touched(); };
    const release = () => { if (held) { held = false; touched(); } };
    const enter = (event: PointerEvent) => { if (event.pointerType === "mouse") hovered = true; };
    const leave = () => { hovered = false; };

    const timer = window.setInterval(() => {
      const end = list.scrollWidth - list.clientWidth;
      if (end <= 4 || held || hovered || !visible || document.hidden || calm.matches) return;
      if (performance.now() < restUntil || area.querySelector(":focus-visible")) return;
      const start = (list.firstElementChild as HTMLElement | null)?.offsetLeft ?? 0;
      const next = nextStop([...list.children].map((item) => (item as HTMLElement).offsetLeft - start), list.scrollLeft, end, direction);
      direction = next.direction;
      list.scrollTo({ left: next.left, behavior: "smooth" });
    }, seconds * 1000);

    const watcher = new IntersectionObserver(([entry]) => { visible = !!entry?.isIntersecting; }, { threshold: 0.5 });
    watcher.observe(list);
    const listening = new AbortController();
    const options = { passive: true, signal: listening.signal };
    area.addEventListener("pointerdown", hold, options);
    area.addEventListener("touchstart", hold, options);
    area.addEventListener("wheel", touched, options);
    area.addEventListener("keydown", touched, options);
    area.addEventListener("pointerenter", enter, options);
    area.addEventListener("pointerleave", leave, options);
    // On the window: a finger can lift outside the row. A touch that becomes a scroll ends its pointer early
    // (pointercancel), so for touch only the finger lifting counts.
    window.addEventListener("pointerup", release, options);
    window.addEventListener("pointercancel", (event) => { if (event.pointerType !== "touch") release(); }, options);
    window.addEventListener("touchend", release, options);
    window.addEventListener("touchcancel", release, options);
    return () => { window.clearInterval(timer); watcher.disconnect(); listening.abort(); };
  }, [row, on, seconds]);
}
