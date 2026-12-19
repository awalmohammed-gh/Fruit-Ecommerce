/**
 * useNearViewport: becomes true once an element is close to the screen (or, with idle, once the page has loaded and the
 * browser is idle), so home page shelves and pictures load just before they are seen. Module: hooks.
 * Returns a ref to attach and the near flag.
 */
import { useEffect, useRef, useState } from "react";
import { whenIdle } from "../utils/lazyPage";

interface NearViewportOptions {
  /** How far ahead of the screen counts as near (an IntersectionObserver rootMargin). */
  margin?: string;
  /** Also become near once the page has loaded and the browser is idle, so the work is done before the shopper
   *  scrolls there instead of while they scroll. */
  idle?: boolean;
}

export function useNearViewport(enabled = true, { margin = "240px 0px", idle = false }: NearViewportOptions = {}) {
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  const supported = typeof IntersectionObserver !== "undefined";
  useEffect(() => {
    if (!enabled || seen || !ref.current || !supported) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setSeen(true);
    }, { rootMargin: margin });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [enabled, seen, supported, margin]);
  useEffect(() => {
    if (!enabled || seen || !idle) return;
    let active = true;
    whenIdle(() => { if (active) setSeen(true); });
    return () => { active = false; };
  }, [enabled, seen, idle]);
  return { ref, near: !enabled || seen || !supported };
}
