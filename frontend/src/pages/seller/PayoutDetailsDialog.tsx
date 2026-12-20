/**
 * Where GreenFarm sends a seller's money. Module: pages/seller; opened from SellerEarnings by the owner only.
 * Asks for the password, because someone at an unlocked phone could otherwise send the money to themselves; the server
 * checks it and tells the owner by email. The saved number is never shown in full, so it is typed again each time.
 * Props: slug, networks (from the server), details (what is saved now), onClose, onSaved.
 */
import { useState } from "react";
import Choices from "../../components/admin/Choices";
import FormDialog, { RadioList, TextField } from "../../components/admin/FormDialog";
import ui from "../../components/admin/ui.module.css";
import { earningsApi, type PayoutDetails } from "../../frontApisRoute/earnings";
import { useSubmit } from "../../hooks/useSubmit";

interface PayoutDetailsDialogProps { slug: string; networks: { key: string; label: string }[]; details: PayoutDetails | null; onClose: () => void; onSaved: () => void }

export default function PayoutDetailsDialog({ slug, networks, details, onClose, onSaved }: PayoutDetailsDialogProps) {
  const [method, setMethod] = useState<PayoutDetails["method"]>(details?.method ?? "mobile-money");
  const [network, setNetwork] = useState(networks.find(({ label }) => label === details?.provider)?.key ?? "");
  const [bank, setBank] = useState(details?.method === "bank" ? details.provider : "");
  const [branch, setBranch] = useState(details?.branch ?? "");
  const [number, setNumber] = useState("");
  const [name, setName] = useState(details?.name ?? "");
  const [password, setPassword] = useState("");
  const { busy, error, submit } = useSubmit("Unable to save where your money goes");
  const momo = method === "mobile-money";
  const complete = !!(momo ? network : bank.trim()) && !!number.trim() && !!name.trim() && !!password;
  return (
    <FormDialog title="Where should we send your money?" description="GreenFarm sends your earnings here. Check the number twice: money sent to a wrong number may not come back." submitLabel="Save" busy={busy} error={error} disabled={!complete} onClose={onClose}
      onSubmit={() => { void submit(() => earningsApi.saveDetails(slug, { method, ...(momo ? { network } : { bank: bank.trim(), branch: branch.trim() }), number: number.trim(), name: name.trim(), password }), onSaved); }}>
      <RadioList label="How do you want to be paid?" value={method} onChange={(next) => { setMethod(next); setNumber(""); }} disabled={busy} choices={[{ value: "mobile-money", label: "Mobile money" }, { value: "bank", label: "Bank account" }]} />
      {momo ? <div className={ui.field}>
        <span className={ui.label} id="payout-network-label">Network</span>
        <Choices control={{ id: "payout-network" }} value={network} empty="Choose one" disabled={busy} onChange={setNetwork} groups={[{ choices: networks.map(({ key, label }) => ({ value: key, label })) }]} />
      </div> : <>
        <TextField label="Bank" value={bank} onChange={setBank} max={80} disabled={busy} placeholder="e.g. GCB Bank" />
        <TextField label="Branch (optional)" value={branch} onChange={setBranch} max={80} disabled={busy} />
      </>}
      <TextField label={momo ? "Mobile money number" : "Account number"} type="tel" value={number} onChange={setNumber} max={40} disabled={busy} placeholder={momo ? "e.g. 0244 000 111" : undefined} hint={details ? `Now: ${details.provider} ${details.number}. Type the full number again.` : undefined} />
      <TextField label="Name on the account" value={name} onChange={setName} max={80} disabled={busy} hint="Exactly as the network or bank has it." />
      <TextField label="Your GreenFarm password" type="password" autoComplete="current-password" value={password} onChange={setPassword} max={200} disabled={busy} hint="So nobody else can change where your money goes." />
    </FormDialog>
  );
}
