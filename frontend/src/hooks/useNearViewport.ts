import { useEffect, useRef, useState } from "react";

export function useNearViewport(enabled = true) {
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  const supported = typeof IntersectionObserver !== "undefined";
  useEffect(() => {
    if (!enabled || seen || !ref.current || !supported) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setSeen(true);
    }, { rootMargin: "240px 0px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [enabled, seen, supported]);
  return { ref, near: !enabled || seen || !supported };
}
