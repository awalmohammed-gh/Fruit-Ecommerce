/**
 * The commission calculator: try any price and percentage, or test a real product. Module: admin, finance.
 * The first works in the browser and saves nothing. The second asks the server (financeApi.testRate), which uses the
 * same steps and sums as checkout and says which rule decided.
 */
import { useState, type FormEvent } from "react";
import { CalculatorIcon, CheckIcon, MinusIcon } from "lucide-react";
import { NumberField } from "../../../../components/admin/FormDialog";
import { SearchInput, Segmented } from "../../../../components/admin/Filters";
import { ErrorState, LoadingState, Notice } from "../../../../components/admin/States";
import { financeApi, type ProductRate, type RateTest } from "../../../../frontApisRoute/finance";
import { useResource } from "../../../../hooks/useResource";
import { percentText, readPercent, split } from "../../../../utils/commission";
import { readCedis } from "../../../../utils/commissionRanges";
import { date, money } from "../../lib/format";
import { PLACE, rangeText, sourceText } from "./ruleText";
import ui from "../../../../components/admin/ui.module.css";
import styles from "./commission.module.css";

const readQuantity = (text: string) => { const value = Number(text); return Number.isInteger(value) && value >= 1 && value <= 1000 ? value : null; };

function Quantity({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <label className={ui.field}><span className={ui.label}>Quantity</span><input className={`${ui.input} ${ui.num}`} type="number" min={1} max={1000} step={1} inputMode="numeric" value={value} onChange={(event) => onChange(event.target.value)} /></label>;
}

function Result({ total, commission, receive, rate }: { total: number; commission: number; receive: number; rate: number }) {
  return (
    <dl className={styles.result} aria-live="polite">
      <div className={styles.receive}><dt>Seller receives</dt><dd>{money(receive)}</dd></div>
      <div><dt>GreenFarm keeps</dt><dd>{money(commission)}</dd></div>
      <div className={styles.total}><dt>Customer pays</dt><dd>{money(total)}</dd></div>
      <div className={styles.total}><dt>Percentage</dt><dd>{percentText(rate)}</dd></div>
    </dl>
  );
}

function AnyPrice({ max }: { max: number }) {
  const [price, setPrice] = useState("100"), [percent, setPercent] = useState("5"), [quantity, setQuantity] = useState("1");
  const pesewas = readCedis(price), rate = readPercent(percent, max), count = readQuantity(quantity);
  const total = pesewas !== null && count !== null ? pesewas * count / 100 : null;
  return (
    <div className={styles.calculator}>
      <div className={styles.inputs}>
        <NumberField label="Price of one unit" unit="GHS" value={price} onChange={setPrice} />
        <div className={styles.two}><NumberField label="Percentage" unit="%" value={percent} onChange={setPercent} /><Quantity value={quantity} onChange={setQuantity} /></div>
      </div>
      {total !== null && rate !== null ? <Result total={total} rate={rate} {...split(total, rate)} /> : <p className={ui.hint}>Enter a price, a percentage from 0 to {max} and a quantity from 1 to 1000.</p>}
    </div>
  );
}

/** Why the percentage counts: each place in the order it is asked, up to the one that decided. */
function Steps({ test: { steps, now } }: { test: RateTest }) {
  const decided = steps.findIndex((step) => step.says);
  return (
    <ol className={styles.steps}>
      {steps.map(({ from, says }, index) => (
        <li key={from} data-decided={index === decided || undefined}>
          {index === decided ? <CheckIcon aria-hidden="true" /> : <MinusIcon aria-hidden="true" />}
          <span><strong>{PLACE[from]}</strong> {index === decided ? `decides: ${sourceText(now)}${now.band ? ` (${rangeText(now.band)})` : ""}` : decided !== -1 && index > decided ? `not needed${says ? ` (would say ${percentText(says.rate)})` : ""}` : "says nothing about this price"}</span>
        </li>
      ))}
    </ol>
  );
}

function Tested({ asked }: { asked: { product: string; size: string; price: string; quantity: string } }) {
  const { data, error, reload } = useResource(JSON.stringify(asked), () => financeApi.testRate(asked));
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <LoadingState label="Working it out" />;
  return (
    <div className={styles.tested}>
      <Result total={data.total} rate={data.now.rate} commission={data.now.commission} receive={data.now.receive} />
      <Steps test={data} />
      {!data.on && <Notice tone="info">{data.startsAt ? `Commission starts on ${date(data.startsAt)}. Until then orders carry 0%.` : "Commission is off, so orders carry 0% for now. This is what would count."}</Notice>}
      {data.later.map((entry) => <Notice key={entry.starts} tone="info">From {date(entry.starts)}: {percentText(entry.rate)} ({sourceText(entry)}). GreenFarm keeps {money(entry.commission)} and the seller gets {money(entry.receive)}.</Notice>)}
    </div>
  );
}

function RealProduct() {
  const [search, setSearch] = useState("");
  const found = useResource(search ? `admin-rates-try:${search}` : null, () => financeApi.products({ search }));
  const [product, setProduct] = useState<ProductRate | null>(null);
  const [size, setSize] = useState(""), [price, setPrice] = useState(""), [quantity, setQuantity] = useState("1");
  const [asked, setAsked] = useState<Parameters<typeof financeApi.testRate>[0] | null>(null);
  const pickSize = (from: ProductRate, id: string) => { setSize(id); setPrice(String(from.sizes.find((entry) => entry._id === id)?.price ?? "")); setAsked(null); };
  const pick = (chosen: ProductRate) => { setProduct(chosen); pickSize(chosen, chosen.sizes[0]?._id ?? ""); };
  const ready = !!product && !!size && readCedis(price) !== null && readQuantity(quantity) !== null;
  const check = (event: FormEvent) => { event.preventDefault(); if (ready) setAsked({ product: product._id, size, price, quantity }); };
  const results = found.data?.products.slice(0, 6) ?? [];
  if (!product) return (
    <div className={styles.picker}>
      <SearchInput value={search} onChange={setSearch} placeholder="Product name, then Enter" label="Find a seller's product" />
      {found.error && <ErrorState message={found.error} onRetry={found.reload} />}
      {search && !found.data && !found.error && <LoadingState label="Searching" />}
      {search && found.data && !results.length && <p className={ui.hint}>No seller's product has that name.</p>}
      {search && results.length > 0 && <ul className={styles.found}>{results.map((entry) => <li key={entry._id}><button type="button" onClick={() => pick(entry)}><strong>{entry.name}</strong> <span className={ui.cellSecondary}>{entry.seller}</span></button></li>)}</ul>}
    </div>
  );
  return (
    <div className={styles.calculator}>
      <form className={styles.inputs} onSubmit={check} noValidate>
        <p className={styles.chosen}><strong>{product.name}</strong> <span className={ui.cellSecondary}>{product.seller}</span> <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} onClick={() => { setProduct(null); setAsked(null); }}>Choose another</button></p>
        <label className={ui.field}><span className={ui.label}>Size</span><select className={ui.select} value={size} onChange={(event) => pickSize(product, event.target.value)}>{product.sizes.map((entry) => <option key={entry._id} value={entry._id}>{entry.label}</option>)}</select></label>
        <NumberField label="Price of one unit" unit="GHS" value={price} onChange={(value) => { setPrice(value); setAsked(null); }} hint="Try a price the seller may choose." />
        <Quantity value={quantity} onChange={(value) => { setQuantity(value); setAsked(null); }} />
        <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!ready}>Check this product</button>
      </form>
      {asked ? <Tested asked={asked} /> : <p className={ui.hint}>Check to see which rule counts and why.</p>}
    </div>
  );
}

export default function Calculator({ max }: { max: number }) {
  const [mode, setMode] = useState<"any" | "real">("any");
  return (
    <section className={styles.calculatorCard} aria-labelledby="commission-calculator">
      <div className={styles.calculatorHead}><span className={styles.tile} data-level="normal"><CalculatorIcon aria-hidden="true" /></span><div><h2 id="commission-calculator">Commission calculator</h2><p>Nothing is saved here.</p></div></div>
      <div className={styles.calculatorBody}>
        <Segmented label="What to try" value={mode} onChange={setMode} options={[{ value: "any", label: "Any price" }, { value: "real", label: "A real product" }]} />
        {mode === "any" ? <AnyPrice max={max} /> : <RealProduct />}
      </div>
    </section>
  );
}
