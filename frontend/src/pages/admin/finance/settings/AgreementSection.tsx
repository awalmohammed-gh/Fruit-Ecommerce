/**
 * Who accepted the seller agreement as it reads now, and a reminder for the others: all at once, or one of them.
 * Module: admin, finance. The server asks each business at most once a day; `asked` says who had theirs today.
 * Props: progress; canWrite (the Super Admin) shows the buttons; onChanged loads the list again.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2Icon, CheckIcon, FileTextIcon, InfoIcon, SendIcon, UsersIcon } from "lucide-react";
import { Notice } from "../../../../components/admin/States";
import { financeApi, type AgreementProgress } from "../../../../frontApisRoute/finance";
import { useSubmit } from "../../../../hooks/useSubmit";
import { number, plural } from "../../lib/format";
import ui from "../../../../components/admin/ui.module.css";
import { Section } from "./Section";
import styles from "./settings.module.css";

/** The list starts with this many names. */
const SHOWN = 4;

export default function AgreementSection({ progress, canWrite, onChanged }: { progress: AgreementProgress; canWrite: boolean; onChanged: () => void }) {
  const { sellers, accepted, waiting } = progress, missing = sellers - accepted;
  const share = Math.round((accepted / sellers) * 100);
  const [all, setAll] = useState(false);
  const { busy, error, submit } = useSubmit("Unable to remind the sellers");
  const remind = (seller?: string) => { void submit(() => financeApi.remindAgreements(seller), onChanged); };
  const everyoneAsked = waiting.every((seller) => seller.asked);
  return (
    <Section id="agreement" icon={FileTextIcon} title="Seller agreement" text="How sellers' money is kept, when they are paid, and what GreenFarm's percentage is."
      side={<div className={styles.progress}>
        <span><b>{number(accepted)} of {number(sellers)} accepted</b>{share}%</span>
        <progress max={sellers} value={accepted} aria-label="Sellers who accepted the agreement" />
      </div>}>
      <div className={styles.agreement}>
        <div className={styles.stack}>
          <div className={styles.callout}>
            {missing ? <InfoIcon aria-hidden="true" /> : <CheckCircle2Icon aria-hidden="true" />}
            <p>{missing ? <><b>{plural(missing, "seller")} {missing === 1 ? "hasn't" : "haven't"} accepted yet</b>They can still sell. Ask them before GreenFarm starts keeping a percentage.</>
              : <><b>Every seller accepted</b>They all agreed to the wording as it reads now.</>}</p>
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <div className={styles.actions}>
            {canWrite && missing > 0 && <button type="button" className={`${ui.button} ${ui.primary}`} disabled={busy || everyoneAsked} onClick={() => remind()}>
              <SendIcon aria-hidden="true" /> {everyoneAsked ? "All asked today" : "Ask them to accept"}</button>}
            <Link to="/sell/terms" target="_blank" rel="noopener" className={`${ui.button} ${ui.secondary}`}><FileTextIcon aria-hidden="true" /> Read seller terms</Link>
          </div>
        </div>
        {missing > 0 && <div className={styles.waiting}>
          <h3><UsersIcon aria-hidden="true" /> Haven't accepted ({number(missing)})</h3>
          <ul>
            {(all ? waiting : waiting.slice(0, SHOWN)).map((seller) => (
              <li key={seller._id}>
                <span>{seller.name}</span>
                {seller.asked ? <span className={styles.asked}><CheckIcon aria-hidden="true" /> Asked today</span>
                  : canWrite && <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} disabled={busy} onClick={() => remind(seller._id)} aria-label={`Remind ${seller.name}`}><SendIcon aria-hidden="true" /> Remind</button>}
              </li>
            ))}
          </ul>
          {!all && waiting.length > SHOWN && <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => setAll(true)}>Show {waiting.length - SHOWN} more</button>}
          {all && missing > waiting.length && <p className={ui.hint}>And {number(missing - waiting.length)} more.</p>}
        </div>}
      </div>
    </Section>
  );
}
