/**
 * usePhone: whether the store is at its phone width, where the bottom tabs show (phoneViewport). Module: hooks.
 * It follows the window, so turning the phone or resizing the browser switches at once.
 */
import { useSyncExternalStore } from "react";
import { phoneViewport } from "../components/navbar/navConfig";

const phone = () => window.matchMedia(phoneViewport);
function watch(changed: () => void) {
  const query = phone();
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

export const usePhone = () => useSyncExternalStore(watch, () => phone().matches);
