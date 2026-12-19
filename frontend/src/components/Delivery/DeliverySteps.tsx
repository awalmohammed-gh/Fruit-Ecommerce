/**
 * DeliverySteps: the five steps of a delivery (assigned to delivered) as a progress line, so the rider always sees how
 * far along it is. Module: components/Delivery; used by the dashboard and the assigned deliveries page.
 * Props: status (the delivery's status), className. No state.
 */
import { Check } from "lucide-react";
import type { DeliveryStatus } from "../../types";
import styles from "./DeliverySteps.module.css";

// The whole journey of a delivery, so the rider always sees how far along it is. Shared by the dashboard and the
// assigned deliveries page, so both show the same five steps.
const STEPS: { status: DeliveryStatus; label: string }[] = [
  { status: "Assigned", label: "Assigned" },
  { status: "Accepted", label: "Accepted" },
  { status: "Picked Up", label: "Picked up" },
  { status: "On The Way", label: "On the way" },
  { status: "Delivered", label: "Delivered" },
];

export default function DeliverySteps({ status, className = "" }: { status: DeliveryStatus; className?: string }) {
  const current = Math.max(0, STEPS.findIndex((step) => step.status === status));
  // A delivered order has every step done, the last one included.
  const done = (index: number) => index < current || status === "Delivered";
  return (
    <ol className={`${styles.steps} ${className}`} aria-label="Delivery progress">
      {STEPS.map(({ label }, index) => (
        <li key={label} data-state={done(index) ? "done" : index === current ? "current" : "upcoming"} aria-current={index === current ? "step" : undefined}>
          <span className={styles.dot}>{done(index) ? <Check aria-hidden="true" /> : index + 1}</span>
          <span className={styles.label}>{label}</span>
        </li>
      ))}
    </ol>
  );
}
