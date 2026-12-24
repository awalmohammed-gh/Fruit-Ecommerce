/**
 * LocationPill: whether the rider's live location is on, in the workspace header, on the pages that load the rider's
 * deliveries (the dashboard and Deliveries). Module: pages/delivery.
 * It is always on while an order is carried, so there is nothing to switch. When the phone refuses it, BlockedLocation
 * says how to allow it, with "try again". Props: state and retry come from components/Delivery/useLocationShare.ts.
 */
import { createPortal } from "react-dom";
import { MapPin, TriangleAlert } from "lucide-react";
import type { useLocationShare } from "../../components/Delivery/useLocationShare";
import { usePartner } from "./DeliveryLayout";
import styles from "./LocationPill.module.css";

type Share = ReturnType<typeof useLocationShare>;
const WORDS: Record<Share["state"], { word: string; title: string }> = {
  on: { word: "ON", title: "Customers can follow you while you carry their order" },
  off: { word: "READY", title: "Turns on by itself when you pick up an order" },
  blocked: { word: "OFF", title: "This phone doesn't allow GreenFarm to see its location" },
};

export default function LocationPill({ state }: Pick<Share, "state">) {
  const { locationSlot } = usePartner();
  const { word, title } = WORDS[state];
  return locationSlot && createPortal(
    <p className={styles.pill} data-state={state} title={title}><MapPin size={16} aria-hidden="true" /><span>Location sharing:</span> <b>{word}</b></p>, locationSlot);
}

export function BlockedLocation({ state, retry }: Share) {
  if (state !== "blocked") return null;
  return (
    <p className={styles.blocked} role="status"><TriangleAlert aria-hidden="true" />
      <span><strong>Your live location is blocked,</strong> so customers can't follow their order. Allow location for GreenFarm in your phone's browser settings, then <button type="button" onClick={retry}>try again</button>.</span>
    </p>
  );
}
