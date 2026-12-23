/**
 * The top of the Commission Management page: whether commission is collected, a card for each kind of rule with its real
 * count, and how one rule is chosen. Module: admin, finance.
 * There is one switch for commission, in Tax & money settings, because it needs a first day and a notice to sellers.
 */
import { ArrowRightIcon, CoinsIcon, InfoIcon, LayersIcon, PencilIcon, SettingsIcon, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import Badge from "../../../../components/admin/Badge";
import type { Rates } from "../../../../frontApisRoute/finance";
import { percentText } from "../../../../utils/commission";
import { date } from "../../lib/format";
import { LEVEL_ICON, LEVELS, type Level } from "./levels";
import { categoryRules } from "./ruleText";
import ui from "../../../../components/admin/ui.module.css";
import styles from "./commission.module.css";

export function CollectionStatus({ on, startsAt }: Rates) {
  return (
    <section className={styles.collection} aria-label="Commission collection">
      <span className={styles.tile} data-level="normal"><CoinsIcon aria-hidden="true" /></span>
      <div>
        <p className={styles.collectionTitle}>Commission collection <Badge tone={on ? "success" : startsAt ? "info" : "neutral"}>{on ? "Active" : startsAt ? "Scheduled" : "Off"}</Badge></p>
        <p className={ui.hint}>{startsAt ? <>{on ? "Active since" : "Starts on"} <strong>{date(startsAt)}</strong></> : "Sellers receive their full price"}</p>
      </div>
      <Link to="/admin/finance/settings" className={`${ui.button} ${ui.secondary} ${ui.small}`}><SettingsIcon aria-hidden="true" /> Manage</Link>
    </section>
  );
}

export type RuleTab = "ranges" | "categories" | "products" | "sizes" | "history";
const DefaultIcon = LEVEL_ICON.normal;

/** `onChange` is missing for staff who may only look. */
export function RuleCards({ rates, onOpen, onChange }: { rates: Rates; onOpen: (tab: RuleTab) => void; onChange?: (() => void) | undefined }) {
  const cards: { level: Level | "range"; icon: LucideIcon; title: string; value: string; text: string; tab: RuleTab; action: string }[] = [
    { level: "range", icon: LayersIcon, title: "Price ranges", value: String(rates.normal.bands.length), text: "Default percentages by selling price.", tab: "ranges", action: "Manage ranges" },
    { level: "category", icon: LEVEL_ICON.category, title: "Category rules", value: String(categoryRules(rates)), text: "Categories with their own rule.", tab: "categories", action: "Manage categories" },
    { level: "product", icon: LEVEL_ICON.product, title: "Product rules", value: String(rates.own.products), text: "Products with their own rule.", tab: "products", action: "Manage products" },
    { level: "size", icon: LEVEL_ICON.size, title: "Variant rules", value: String(rates.own.sizes), text: "Sizes and packs, like 5kg or a carton.", tab: "sizes", action: "Manage variants" },
  ];
  const { rate, bands } = rates.normal;
  return (
    <div className={styles.cards}>
      <section className={styles.card} data-level="normal">
        <span className={styles.tile}><DefaultIcon aria-hidden="true" /></span>
        <h2>Default rate</h2><p className={styles.value}>{rate === null ? "Not set" : percentText(rate)}</p>
        <p className={styles.cardText}>{bands.length ? "For prices outside every range." : "Used when no other rule applies."}</p>
        {onChange ? <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onChange}><PencilIcon aria-hidden="true" /> Change</button>
          : <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => onOpen("ranges")}>View <ArrowRightIcon aria-hidden="true" /></button>}
      </section>
      {cards.map(({ icon: Icon, ...card }) => (
        <section key={card.tab} className={styles.card} data-level={card.level}>
          <span className={styles.tile}><Icon aria-hidden="true" /></span>
          <h2>{card.title}</h2><p className={styles.value}>{card.value}</p>
          <p className={styles.cardText}>{card.text}</p>
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => onOpen(card.tab)}>{onChange ? card.action : card.action.replace("Manage", "View")} <ArrowRightIcon aria-hidden="true" /></button>
        </section>
      ))}
    </div>
  );
}

export function HowItWorks() {
  return (
    <section className={styles.how} aria-labelledby="how-commission-works">
      <div className={styles.howText}>
        <h2 id="how-commission-works"><InfoIcon aria-hidden="true" /> How commission works</h2>
        <p>When a customer buys a seller's product, GreenFarm keeps a percentage of the seller's price. The customer pays nothing extra.</p>
      </div>
      <div className={styles.priority}>
        <p>Which rule applies? <span>The first one that covers the price.</span></p>
        <ol>{LEVELS.map(({ level, name, example }, index) => <li key={level} data-level={level}><span className={styles.number}>{index + 1}</span><strong>{name}</strong><span>{example}</span></li>)}</ol>
      </div>
    </section>
  );
}

/** Every line is what the server does today (FINANCE.md). */
const FACTS = [
  "Commission comes out of the seller's price. It is never added to what the customer pays, and never taken from delivery or tax.",
  "The price of one unit decides, not the total of the order.",
  "In each rule a price range comes before its percentage. Percentages are never added up.",
  "A change that costs sellers more starts after 7 days' notice. Anything else starts as soon as you save.",
  "Only new orders change. Orders already placed keep the percentage they were placed with.",
  "0% means GreenFarm takes nothing. Empty means the next rule is asked.",
];
export function ImportantToKnow() {
  return <section className={styles.facts} aria-labelledby="commission-facts"><h2 id="commission-facts">Important to know</h2><ul>{FACTS.map((fact) => <li key={fact}>{fact}</li>)}</ul></section>;
}
