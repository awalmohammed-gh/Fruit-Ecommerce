/**
 * CheckoutCard: one numbered white card of the checkout page (1 Delivery address, 2 Your items, 3 Payment).
 * Module: components/Checkout. Props: number, title, action (a button or link beside the title), children.
 */
import { useId, type ReactNode } from "react";

export default function CheckoutCard({ number, title, action, children }: { number: number; title: string; action?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="checkout-card" aria-labelledby={id}>
      <header>
        <span className="checkout-number" aria-hidden="true">{number}</span>
        <h2 id={id}>{title}</h2>
        {action}
      </header>
      <div className="checkout-card-body">{children}</div>
    </section>
  );
}
