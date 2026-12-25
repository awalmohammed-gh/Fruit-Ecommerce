/** useMedia: whether a media query is true now. It follows the window, so resizing switches at once. Module: hooks. */
import { useCallback, useSyncExternalStore } from "react";

export function useMedia(query: string) {
  const watch = useCallback((changed: () => void) => {
    const media = window.matchMedia(query);
    media.addEventListener("change", changed);
    return () => media.removeEventListener("change", changed);
  }, [query]);
  return useSyncExternalStore(watch, () => window.matchMedia(query).matches);
}
