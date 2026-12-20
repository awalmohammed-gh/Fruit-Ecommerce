/**
 * Quick Entry: the box where a seller writes about a product in their own words, and the form is filled in from it.
 * EntryChoice: the two ways to add a product (Quick Entry or Manual Entry). QuickEntry: the box itself. QuickSummary: what
 * was filled in and what still needs an answer, shown above the form.
 * Module: components/admin. Reused by pages/seller/SellerProductForm.tsx and pages/admin/AdminProductForm.tsx.
 *
 * Flow: the text is read in the browser by utils/quickEntry.ts, with the product types and selling units the form already
 * loaded. No request is sent and nothing is saved: onFill hands the result to the parent form, where the seller checks it
 * and saves it the normal way, with all of the server's checks.
 *
 * QuickEntry props: text and onText (kept by the parent, so going back to change it loses nothing), catalogue, units,
 * categories (the slugs that can be chosen), filled (the form already has something in it: replacing it is asked first),
 * onFill(result). State: failed (nothing was recognised), replacing (the question before replacing).
 * QuickSummary props: result, about (only the questions of that part of the form), name, kind, options (as they are in the
 * form now, so the list is never out of date), onChange (back to the text).
 */
import { useRef, useState } from "react";
import { PencilIcon, SparklesIcon } from "lucide-react";
import { MAX_QUICK_TEXT, readQuickEntry, type Question, type QuickResult } from "../../utils/quickEntry";
import { shownLabel, type OptionDraft, type SellingUnit } from "../../utils/optionForm";
import type { ProductCatalogue, ProductType } from "../../utils/productTypes";
import Choices from "./Choices";
import { ConfirmDialog } from "./Modal";
import Panel from "./Panel";
import { Notice } from "./States";
import ui from "./ui.module.css";
import styles from "./QuickEntry.module.css";

export type EntryWay = "quick" | "manual";

export function EntryChoice({ way, onChange }: { way: EntryWay; onChange: (way: EntryWay) => void }) {
  return (
    <Panel>
      <div className={ui.field}>
        <span id="entry-way-label" className={ui.label}>How do you want to add it?</span>
        <Choices control={{ id: "entry-way" }} value={way} cards empty="Choose one" onChange={(value) => onChange(value as EntryWay)}
          groups={[{ choices: [
            { value: "quick", label: "Quick Entry", hint: "Write it in your own words, and we fill in the form for you." },
            { value: "manual", label: "Manual Entry", hint: "Answer the questions yourself, one step at a time." },
          ] }]} />
      </div>
    </Panel>
  );
}

const examples = [
  "Local rice, 5kg bag GH₵95, 30 bags. 25kg bag GH₵450, 10 bags.",
  "Fresh eggs, tray of 30 eggs GH₵75, 20 trays in stock.",
  "Tomatoes, small basket 60 cedis, large basket 150 cedis. I have 8 small baskets and 4 large baskets.",
];

interface QuickEntryProps {
  text: string; onText: (text: string) => void;
  catalogue: ProductCatalogue; units: SellingUnit[]; categories: readonly string[];
  filled: boolean; onFill: (result: QuickResult) => void;
}

export default function QuickEntry({ text, onText, catalogue, units, categories, filled, onFill }: QuickEntryProps) {
  const [failed, setFailed] = useState("");
  const [replacing, setReplacing] = useState<QuickResult | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const write = (next: string) => { onText(next); setFailed(""); };

  const send = () => {
    const result = text.trim() ? readQuickEntry(text, catalogue, units, categories) : null;
    if (!result?.found) {
      setFailed(result ? "We couldn't find a product in this. Write its name, its size and its price, like the examples, or choose Manual Entry." : "Write about your product first.");
      box.current?.focus();
    } else if (filled) setReplacing(result);
    else onFill(result);
  };

  return (
    <Panel title="Tell us about your product" description="Write it the way you would tell a customer.">
      <div className={styles.entry}>
        <div className={ui.field}>
          <label className={ui.label} htmlFor="quick-text">Product, sizes, prices and stock</label>
          <span id="quick-hint" className={ui.hint}>One product at a time. Say the size, the price and how many you have.</span>
          <textarea ref={box} id="quick-text" className={`${ui.textarea} ${styles.box}`} rows={5} maxLength={MAX_QUICK_TEXT} value={text} placeholder={examples[0]}
            aria-invalid={failed ? true : undefined} aria-describedby={failed ? "quick-hint quick-error" : "quick-hint"} onChange={(event) => write(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); send(); } }} />
          {failed ? <span id="quick-error" className={styles.error} role="alert">{failed}</span> : <span className={ui.hint}>{text.length}/{MAX_QUICK_TEXT}</span>}
        </div>
        <div className={styles.actions}>
          <button type="button" className={`${ui.button} ${ui.primary}`} onClick={send}><SparklesIcon aria-hidden="true" /> Fill in the form</button>
          <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => { write(""); box.current?.focus(); }} disabled={!text}>Clear</button>
          <span className={ui.hint}>Nothing is saved yet. You check everything first.</span>
        </div>
        <div className={ui.field}>
          <span id="quick-examples" className={ui.label}>Examples</span>
          <span className={ui.hint}>Tap one to use it, then change the words to yours.</span>
          <div className={styles.examples} role="group" aria-labelledby="quick-examples">
            {examples.map((example) => <button key={example} type="button" className={styles.example} onClick={() => { write(example); box.current?.focus(); }}>{example}</button>)}
          </div>
        </div>
      </div>
      <ConfirmDialog open={!!replacing} title="Replace what is in the form?" tone="primary" confirmLabel="Replace it"
        message="The name, category, product type, sizes, prices and stock in the form are replaced by what you wrote here. Your photo and description stay."
        onClose={() => setReplacing(null)} onConfirm={() => { if (replacing) onFill(replacing); setReplacing(null); }} />
    </Panel>
  );
}

const ghs = (price: string) => Number(price).toLocaleString("en-GH", { style: "currency", currency: "GHS" });
/** "25kg bag: GH₵450.00, 10 in stock". What is missing is said, never left out. */
function optionText(draft: OptionDraft, units: SellingUnit[], type: ProductType | null) {
  const stock = draft.availability === "pre-order" ? "on pre-order" : draft.stock.trim() ? `${draft.stock} in stock` : "no stock yet";
  return `${shownLabel(draft, units, type) || "No size yet"}: ${draft.price.trim() ? ghs(draft.price) : "no price yet"}, ${stock}`;
}

interface SummaryProps { result: QuickResult; about?: Question["about"]; name: string; kind: string; drafts: OptionDraft[]; units: SellingUnit[]; type: ProductType | null; onChange: () => void }

export function QuickSummary({ result, about, name, kind, drafts, units, type, onChange }: SummaryProps) {
  // What is only missing is marked at its own field, and goes away there once it is filled in.
  const questions = result.questions.filter((question) => !question.missing && !(question.needsCategory && kind) && (!about || question.about === about));
  const list = questions.length > 0 && (
    <div className={styles.check}>
      <strong>Please check</strong>
      <ul>{questions.map((question) => <li key={question.text}>{question.text}</li>)}</ul>
    </div>
  );
  if (about === "prices") return list ? <Notice tone="warning">{list}</Notice> : null;
  return (
    <div className={styles.summary} role="status">
      <div className={styles.summaryHead}>
        <h2><SparklesIcon aria-hidden="true" /> We filled in the form for you</h2>
        <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={onChange}><PencilIcon aria-hidden="true" /> Change my text</button>
      </div>
      <p>Check each step, then add your photo. Nothing is saved yet.</p>
      <ul>
        <li><strong>{name.trim() || "No name yet"}</strong>{kind && ` · ${kind}`}</li>
        {drafts.map((draft) => <li key={draft.key}>{optionText(draft, units, type)}</li>)}
      </ul>
      {list}
    </div>
  );
}
