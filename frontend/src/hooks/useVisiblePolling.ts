import { useEffect } from "react";

/** Keep live views current while visible, with one catch-up after a long absence. */
export function useVisiblePolling(refresh: () => void, interval: number, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    let last = Date.now();
    let timer: number | undefined;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      last = Date.now();
      refresh();
    };
    const visibilityChanged = () => {
      window.clearInterval(timer);
      if (document.visibilityState !== "visible") return;
      if (Date.now() - last >= interval) tick();
      timer = window.setInterval(tick, interval);
    };
    visibilityChanged();
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [refresh, interval, enabled]);
}
