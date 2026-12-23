/**
 * "Withdraw your money" on the seller's Earnings page. Module: pages/seller. Parent: SellerEarnings.
 * Shows what is ready, the button that asks GreenFarm to send it, and how far a request is: Requested, Being sent, Paid.
 * The server decides whether the button works and gives the reason when it doesn't (`whyNot`), so this page has no
 * rules of its own. It never sends money: GreenFarm's staff check the request and pay.
 *
 * Props: slug, withdrawal and details (from GET /earnings), isOwner (only the owner may ask), onChanged (loads the page again).
 * State: the dialog. API: earningsApi.withdraw (with the password) and stopWithdrawal.
 */
import { useState } from "react";
import { HandCoinsIcon } from "lucide-react";
import FormDialog, { TextField } from "../../components/admin/FormDialog";
import Panel from "../../components/admin/Panel";
import { Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { earningsApi, type PayoutDetails, type WithdrawalState } from "../../frontApisRoute/earnings";
import { useSubmit } from "../../hooks/useSubmit";
import { date, money } from "../admin/lib/format";
import pages from "../admin/pages.module.css";
import styles from "./SellerLayout.module.css";

function WithdrawDialog({ slug, amount, details, onClose, onSaved }: { slug: string; amount: number; details: PayoutDetails; onClose: () => void; onSaved: () => void }) {
  const [password, setPassword] = useState("");
  const { busy, error, submit } = useSubmit("Unable to send your request");
  return (
    <FormDialog title={`Withdraw ${money(amount)}?`} description="GreenFarm checks your request, then sends everything that is ready." submitLabel="Request withdrawal" busy={busy} error={error} disabled={!password} onClose={onClose}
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

/** Requested, Being sent, Paid. `sending`: staff have started the payment. */
function Progress({ sending }: { sending: boolean }) {
  const steps = [
    { label: "Requested", state: sending ? "done" : "current" }, { label: "Being sent", state: sending ? "current" : "upcoming" }, { label: "Paid", state: "upcoming" },
  ];
  return (
    <ol className={styles.progress} aria-label="Your withdrawal">
      {steps.map(({ label, state }) => <li key={label} className={styles[state]} aria-current={state === "current" ? "step" : undefined}><span className={styles.progressDot} aria-hidden="true" />{label}</li>)}
    </ol>
  );
}

interface WithdrawalProps { slug: string; withdrawal: WithdrawalState; details: PayoutDetails | null; isOwner: boolean; onChanged: () => void }

export default function Withdrawal({ slug, withdrawal, details, isOwner, onChanged }: WithdrawalProps) {
  const [asking, setAsking] = useState(false);
  const { busy, error, submit } = useSubmit("Unable to take your request back");
  const { amount, request, sending, refused, whyNot } = withdrawal;
  const stop = () => { void submit(() => earningsApi.stopWithdrawal(slug), onChanged); };

  return (
    <Panel title="Withdraw your money" description={isOwner ? "Ask GreenFarm to send everything that is ready." : "Only the owner can ask for the money."}>
      <div className={styles.withdrawal}>
        {request ? <>
          <p className={styles.withdrawalAmount}><strong>{money(request.amount)}</strong><span className={ui.hint}>Asked for on {date(request.at, true)}</span></p>
          <Progress sending={sending} />
          {error && <Notice tone="error">{error}</Notice>}
          {isOwner && !sending && <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy} onClick={stop}>Take my request back</button>}
        </> : <>
          <p className={styles.withdrawalAmount}><strong>{money(Math.max(0, amount))}</strong><span className={ui.hint}>Ready to withdraw</span></p>
          {refused && <Notice>GreenFarm did not send the {money(refused.amount)} you asked for on {date(refused.at)}: {refused.reason}</Notice>}
          {isOwner && <button type="button" className={`${ui.button} ${ui.primary}`} disabled={!!whyNot} aria-describedby={whyNot ? "why-no-withdrawal" : undefined} onClick={() => setAsking(true)}><HandCoinsIcon aria-hidden="true" /> Request withdrawal</button>}
          {whyNot && <p id="why-no-withdrawal" className={ui.hint}>{whyNot}</p>}
        </>}
      </div>
      {asking && details && <WithdrawDialog slug={slug} amount={amount} details={details} onClose={() => setAsking(false)} onSaved={() => { setAsking(false); onChanged(); }} />}
    </Panel>
  );
}
