/**
 * CheckoutPayment: how the order is paid. Module: components/Checkout; used by pages/Checkout.tsx.
 *
 * Customers pay the rider: cash, or mobile money too when GreenFarm takes it (mobileMoney); they choose at the door.
 * Nothing is collected online, so there is nothing to choose here; card payment is shown as not available yet.
 * No state or API calls.
 */
import { Banknote, CircleCheck, CreditCard } from "lucide-react";
import CheckoutCard from "./CheckoutCard";

export default function CheckoutPayment({ mobileMoney }: { mobileMoney: boolean }) {
  return (
    <CheckoutCard number={3} title="Payment">
      <ul className="checkout-payments">
        <li data-selected>
          <Banknote aria-hidden="true" />
          <span><strong>Pay on delivery</strong><span>{mobileMoney ? "Cash or mobile money: choose when the rider arrives." : "Pay the rider in cash when your order arrives."} Check your items first.</span></span>
          <CircleCheck aria-label="Selected" />
        </li>
        <li>
          <CreditCard aria-hidden="true" />
          <span><strong>Credit / debit card</strong><span>Not available yet.</span></span>
        </li>
      </ul>
    </CheckoutCard>
  );
}
