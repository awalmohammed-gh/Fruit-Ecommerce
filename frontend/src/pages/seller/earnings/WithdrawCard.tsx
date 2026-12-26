/**
 * The green "Withdraw cash" card. Module: pages/seller/earnings. Used by SellerEarnings (beside the figures) and
 * OverviewWithdrawal (on the seller's Home page, beside PayoutStatusCard).
 * Shows what is ready, the button that asks GreenFarm to send it, and how far a request is: Requested, Being sent, Paid.
 * The server decides whether the button works and gives the reason when it doesn't (`whyNot`), so this card has no
 * rules of its own. It never sends money: GreenFarm's staff check the request and pay.
 *
 * Props: slug, data (GET /earnings), onChanged (loads the page again), earningsPath (only on Home: the card is
 * wider and links to the Earnings page; how far a request is, a refused one and the next payout are told by PayoutStatusCard there). Only the owner (canChangeDetails) may ask.
 * State: the dialog. API: earningsApi.withdraw (with the password) and stopWithdrawal.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRightIcon, InfoIcon, SendIcon, WalletIcon } from "lucide-react";
import FormDialog, { TextField } from "../../../components/admin/FormDialog";
import { earningsApi, type PayoutDetails, type SellerEarnings } from "../../../frontApisRoute/earnings";
import { useSubmit } from "../../../hooks/useSubmit";
import { date, money, plural } from "../../admin/lib/format";
import pages from "../../admin/pages.module.css";
import workspace from "../SellerLayout.module.css";
import styles from "./earnings.module.css";

function WithdrawDialog({ slug, amount, details, onClose, onSaved }: { slug: string; amount: number; details: PayoutDetails; onClose: () => void; onSaved: () => void }) {
  const [password, setPassword] = useState("");
  const { busy, error, submit } = useSubmit("Unable to send your request");
  return (
    <FormDialog title={`Withdraw ${money(amount)}?`} description="GreenFarm checks your request, then sends everything that is ready." submitLabel="Withdraw cash" busy={busy} error={error} disabled={!password} onClose={onClose}
      onSubmit={() => { void submit(() => earningsApi.withdraw(slug, { expected: amount, password }), onSaved); }}>
      <dl className={pages.summaryList}>
        <div><dt>Send to</dt><dd>{details.provider}</dd></div>
        <div><dt>Number</dt><dd>{details.number}</dd></div>
        <div><dt>Name</dt><dd>{details.name}</dd></div>
      </dl>
      <TextField label="Your GreenFarm password" type="password" autoComplete="current-password" value={password} onChange={setPassword} max={200} autoFocus disabled={busy} hint="So nobody else can ask for your money. We also email you about it." />
    </FormDialog>
  );
}

/** Requested, Being sent, Paid. `sending`: staff have started the payment. Also used by PayoutStatusCard. */
export function Progress({ sending }: { sending: boolean }) {
  const steps = [
    { label: "Requested", state: sending ? "done" : "current" }, { label: "Being sent", state: sending ? "current" : "upcoming" }, { label: "Paid", state: "upcoming" },
  ];
  return (
    <ol className={workspace.progress} aria-label="Your withdrawal">
      {steps.map(({ label, state }) => <li key={label} className={workspace[state]} aria-current={state === "current" ? "step" : undefined}><span className={workspace.progressDot} aria-hidden="true" />{label}</li>)}
    </ol>
  );
}

interface WithdrawCardProps { slug: string; data: SellerEarnings; onChanged: () => void; earningsPath?: string }

export default function WithdrawCard({ slug, data: { withdrawal, balance, details, holdDays, canChangeDetails: isOwner }, onChanged, earningsPath }: WithdrawCardProps) {
  const [asking, setAsking] = useState(false);
  const { busy, error, submit } = useSubmit("Unable to take your request back");
  const request = withdrawal?.request ?? null, sending = !!withdrawal?.sending, amount = withdrawal?.amount ?? 0;
  // No withdrawal at all: GreenFarm hasn't opened payments on this page.
  const whyNot = withdrawal ? withdrawal.whyNot : "GreenFarm doesn't pay sellers through this page yet. You will get a message when it starts.";
  const stop = () => { void submit(() => earningsApi.stopWithdrawal(slug), onChanged); };

  return (<>
    <section className={`${styles.withdraw} ${earningsPath ? styles.withdrawWide : ""}`} aria-labelledby="withdraw-title">
      <div className={styles.withdrawPart}>
        <h2 id="withdraw-title"><WalletIcon aria-hidden="true" /> Withdraw cash</h2>
        <p>{earningsPath ? "Move your earnings from GreenFarm to your mobile money or bank account." : "Ask for your money. GreenFarm checks it, then sends it to your mobile money or bank account."}</p>
      </div>
      <div className={styles.withdrawBox}>
        {request ? <span>You asked for</span> : <details>
          <summary>Available balance <InfoIcon role="img" aria-label="What is this?" /></summary>
          <p>Your part of delivered orders. It is ready {plural(holdDays, "day")} after the customer paid.</p>
        </details>}
        <strong>{money(request ? request.amount : Math.max(0, amount))}</strong>
        {request ? <>
          <span>On {date(request.at, true)}</span>
          {!earningsPath && <Progress sending={sending} />}
        </> : !earningsPath && balance?.payBy && !balance.late && details && <span>Comes by itself by {date(balance.payBy)}</span>}
      </div>
      <div className={styles.withdrawPart}>
        {error && <p role="alert">{error}</p>}
        {withdrawal?.refused && !request && !earningsPath && <p>GreenFarm did not send the {money(withdrawal.refused.amount)} you asked for on {date(withdrawal.refused.at)}: {withdrawal.refused.reason}</p>}
        {!isOwner ? <p>Only the owner can withdraw.</p> : request ? !sending && <button type="button" className={styles.quiet} disabled={busy} onClick={stop}>Take my request back</button> : <>
          <button type="button" disabled={!!whyNot} aria-describedby={whyNot ? "why-no-withdrawal" : undefined} onClick={() => setAsking(true)}><SendIcon aria-hidden="true" /> {earningsPath ? "Withdraw now" : "Withdraw cash"}</button>
          {whyNot && <p id="why-no-withdrawal">{whyNot}</p>}
        </>}
        {earningsPath && <Link to={earningsPath}>View earnings <ArrowRightIcon aria-hidden="true" /></Link>}
      </div>
    </section>
    {/* Outside the dark card, so its colours don't reach the dialog. */}
    {asking && details && <WithdrawDialog slug={slug} amount={amount} details={details} onClose={() => setAsking(false)} onSaved={() => { setAsking(false); onChanged(); }} />}
  </>);
}
