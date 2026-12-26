/**
 * The payout card beside "Withdraw cash" on the seller's Home page: what is happening with their money now, what is on
 * its way, the last payment they got, and where it goes. Module: pages/seller/earnings. Parent: OverviewWithdrawal.
 * Props: data (GET /earnings; the account number is masked by the server), earningsPath (where the account is changed).
 * Which message it shows is decided in lib/earnings.ts (payoutStatus); here are only the words and the picture.
 */
import { Link } from "react-router-dom";
import { CalendarDaysIcon, ChevronRightIcon, CircleAlertIcon, CircleCheckIcon, ClockIcon, CreditCardIcon, SendIcon, type LucideIcon } from "lucide-react";
import type { SellerEarnings } from "../../../frontApisRoute/earnings";
import { date, money } from "../../admin/lib/format";
import { payoutStatus, type PayoutState } from "../lib/earnings";
import { Progress } from "./WithdrawCard";
import styles from "./earnings.module.css";

/** The words for each state, and whether it needs a careful look (amber). */
function words(state: PayoutState, { withdrawal, balance }: SellerEarnings, coming: number): { title: string; text: string; icon: LucideIcon; careful?: boolean } {
  switch (state) {
    case "closed": return { title: "Payments haven't started yet", text: "You will get a message when they do.", icon: ClockIcon };
    case "sending": return { title: "Your money is being sent", text: "You will get a message when it is paid.", icon: SendIcon };
    case "requested": return { title: "Withdrawal requested", text: `On ${date(withdrawal!.request!.at)}. GreenFarm is checking it.`, icon: ClockIcon };
    case "late": return { title: "Your payout is late", text: `It should have come by ${date(balance!.payBy!)}. Contact GreenFarm.`, icon: CircleAlertIcon, careful: true };
    case "refused": return { title: `${money(withdrawal!.refused!.amount)} was not sent`, text: withdrawal!.refused!.reason, icon: CircleAlertIcon, careful: true };
    case "scheduled": return { title: "No withdrawal in progress", text: `Next payout: by ${date(balance!.payBy!)}`, icon: CircleCheckIcon };
    case "none": return { title: "No withdrawal in progress", text: coming > 0 ? `${money(coming)} is on its way to your balance` : "Next payout: not scheduled", icon: CircleCheckIcon };
  }
}

export default function PayoutStatusCard({ data, earningsPath }: { data: SellerEarnings; earningsPath: string }) {
  const { state, pending, coming, last } = payoutStatus(data);
  const { title, text, icon: Icon, careful } = words(state, data, coming);
  const { details, canChangeDetails } = data;
  return (
    <section className={styles.payout} aria-labelledby="payout-title">
      <div className={styles.payoutNow} data-careful={careful || undefined}>
        <span className={styles.payoutNowIcon} aria-hidden="true"><Icon /></span>
        <div>
          <h2 id="payout-title">{title}</h2>
          <p>{text}</p>
        </div>
      </div>
      {(state === "requested" || state === "sending") && <Progress sending={state === "sending"} />}
      <dl className={styles.payoutRows}>
        <div>
          <dt><ClockIcon aria-hidden="true" />Pending withdrawal</dt>
          <dd>{money(pending)}</dd>
        </div>
        <div>
          <dt><CalendarDaysIcon aria-hidden="true" /><span>Last payout{last && <small>{date(last.at)}</small>}</span></dt>
          <dd>{last ? money(last.amount) : "None yet"}</dd>
        </div>
        <div>
          <dt><CreditCardIcon aria-hidden="true" />Payout method</dt>
          <dd><Link to={earningsPath}>{details ? `${details.provider} ${details.number}` : canChangeDetails ? "Add account" : "Not added yet"}<ChevronRightIcon aria-hidden="true" /></Link></dd>
        </div>
      </dl>
    </section>
  );
}
