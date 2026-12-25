/**
 * IncomeBySource: each source of GreenFarm's income from most to least, and what they add up to. Module: admin, revenue.
 * Props: data, onPayments (shows one source's payments in the list below). State: the explanation window.
 * "View details" says what each source is and how it is counted (lib/incomeSources.ts).
 */
import { useState } from "react";
import { ArrowRightIcon, LayersIcon } from "lucide-react";
import Modal from "../../../components/admin/Modal";
import ui from "../../../components/admin/ui.module.css";
import type { Income, IncomeSource } from "../../../frontApisRoute/finance";
import { money, number } from "../lib/format";
import { SOURCE_INFO } from "../lib/incomeSources";
import { shareText } from "../lib/moneyOverview";
import { sourceRows } from "../lib/revenuePage";
import CardHead from "./CardHead";
import SourceIcon from "./SourceIcon";
import styles from "./revenue.module.css";

export default function IncomeBySource({ data, onPayments }: { data: Income; onPayments: (source: IncomeSource) => void }) {
  const [open, setOpen] = useState(false);
  const rows = sourceRows(data);
  const showPayments = (source: IncomeSource) => { setOpen(false); onPayments(source); };
  return (
    <section className={`${styles.card} ${styles.sources}`} aria-labelledby="income-sources">
      <CardHead icon={LayersIcon} id="income-sources" title="Income by Source" text="Where revenue comes from in this period.">
        <button type="button" className={styles.link} onClick={() => setOpen(true)}>View details <ArrowRightIcon aria-hidden="true" /></button>
      </CardHead>
      <ul className={styles.sourceList}>
        {rows.map(({ key, amount, share }) => (
          <li key={key}>
            <SourceIcon source={key} />
            <div><span>{SOURCE_INFO[key].name}</span><i aria-hidden="true"><i style={{ width: `${share}%`, background: SOURCE_INFO[key].color }} /></i></div>
            <strong>{money(amount)}</strong><span>{shareText(share)}</span>
          </li>
        ))}
      </ul>
      <dl className={styles.sourceTotal}>
        {data.income.refunds > 0 && <div><dt>Given back in {data.refunds.count === 1 ? "a refund" : "refunds"}</dt><dd>{money(-data.income.refunds)}</dd></div>}
        <div><dt>Total Platform Income</dt><dd>{money(data.income.net)}</dd></div>
      </dl>
      <Modal open={open} onClose={() => setOpen(false)} wide title="Where GreenFarm's income comes from" description="What each source is, and when its money is counted."
        footer={<button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setOpen(false)}>Close</button>}>
        <ul className={styles.details}>
          {rows.map(({ key, amount, count }) => {
            const { name, what, how, noun } = SOURCE_INFO[key];
            return (
              <li key={key}>
                <SourceIcon source={key} />
                <div>
                  <h3>{name}</h3><p>{what} {how}</p>
                  {count > 0 ? <button type="button" className={styles.link} onClick={() => showPayments(key)}>See {count === 1 ? "the payment" : `the ${number(count)} payments`} <ArrowRightIcon aria-hidden="true" /></button> : <p>No {noun[1]} paid for in this period.</p>}
                </div>
                <strong>{money(amount)}</strong>
              </li>
            );
          })}
        </ul>
      </Modal>
    </section>
  );
}
