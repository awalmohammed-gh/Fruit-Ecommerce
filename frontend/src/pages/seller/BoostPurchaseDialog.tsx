/**
 * BoostPurchaseDialog: buying the plan chosen on the seller Boosts page, in two steps. Module: pages/seller.
 * Parent: SellerBoosts.tsx.
 * 1. The product (product boosts only) and how to pay: mobile money to the owner's phone, or from earnings GreenFarm
 *    holds. Every choice is in view (no drop-down lists).
 * 2. A summary of everything, then "Pay GH₵…". Nothing is sent before that button.
 * Boost Again opens it with the plan and product of an earlier boost (last) filled in. The seller still chooses how to
 * pay, and is told when the price or days are no longer the same.
 * Props: slug, data (the page's; it reloads after every answer), kind, packageId, productId, last, onClose, onDone (reload the page).
 * API: boostsApi.buy. The server takes the price and places from the saved package. The price, days and places shown here
 * go along, so a package changed meanwhile is refused; the summary then shows the new ones and the seller decides again.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftIcon } from "lucide-react";
import FormDialog, { RadioList, TextField } from "../../components/admin/FormDialog";
import { Notice } from "../../components/admin/States";
import { errorMessage } from "../../components/toast/toast";
import ui from "../../components/admin/ui.module.css";
import { boostsApi, type BoostAnswer, type BoostKind, type ProductBoost, type SellerBoosts } from "../../frontApisRoute/boosts";
import { changedSince } from "../../utils/boostHistory";
import { expectedEnd } from "../../utils/boostPackages";
import { placeLabel, placesOf } from "../../utils/boostPlaces";
import { date, money, plural } from "../admin/lib/format";
import pages from "../admin/pages.module.css";
import styles from "./SellerBoosts.module.css";

const NETWORKS = [{ value: "mtn", label: "MTN MoMo" }, { value: "vod", label: "Telecel Cash" }, { value: "atl", label: "AirtelTigo Money" }];
/** Products listed at once; the search box finds the others. */
const SHOWN = 30;

interface BoostPurchaseDialogProps {
  slug: string; storeName: string; data: SellerBoosts; kind: BoostKind; packageId: string;
  /** Boost Again: the product to fill in, and what was bought last time. */
  productId?: string; last?: ProductBoost["package"];
  onClose: () => void; onDone: () => void; onAnswer: (answer: BoostAnswer) => void;
}

export default function BoostPurchaseDialog({ slug, storeName, data, kind, packageId, productId: chosen = "", last, onClose, onDone, onAnswer }: BoostPurchaseDialogProps) {
  const store = kind === "store";
  const pack = (store ? data.storePackages : data.packages).find((entry) => entry._id === packageId);
  const earnings = data.payWith.earnings;
  const [review, setReview] = useState(false);
  const [find, setFind] = useState("");
  const [productId, setProductId] = useState(chosen);
  const [method, setMethod] = useState<"momo" | "earnings" | "">(data.payWith.momo && earnings === null ? "momo" : "");
  const [network, setNetwork] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** "Pay" sits where "Continue" was: it waits a moment, so a double tap can't pay before the summary is read. */
  const [canPay, setCanPay] = useState(false);
  const summary = useRef<HTMLDivElement>(null);
  // The summary takes the place of the questions: screen readers and the keyboard continue from its start.
  useEffect(() => {
    if (!review) return;
    summary.current?.focus();
    const timer = window.setTimeout(() => setCanPay(true), 700);
    return () => { window.clearTimeout(timer); setCanPay(false); };
  }, [review]);

  const free = useMemo(() => data.products.filter((product) => !product.boosted), [data.products]);
  const matches = useMemo(() => {
    const words = find.trim().toLowerCase();
    return (words ? free.filter((product) => product.name.toLowerCase().includes(words)) : free).slice(0, SHOWN);
  }, [find, free]);
  // The chosen product stays listed even when the search no longer matches it.
  const product = free.find((entry) => entry._id === productId);
  const listed = product && !matches.includes(product) ? [product, ...matches] : matches;
  const short = method === "earnings" && !!pack && (earnings ?? 0) < pack.price;
  const complete = !!pack && (store || !!product) && !!method && !short && (method !== "momo" || (!!network && phone.replace(/\D/g, "").length >= 10));
  const payChoices = [
    ...(data.payWith.momo ? [{ value: "momo" as const, label: "Mobile money", hint: "A request comes to your phone. Approve it with your mobile money PIN." }] : []),
    ...(earnings !== null ? [{ value: "earnings" as const, label: "From my earnings", hint: `Taken from money GreenFarm holds for you (${money(earnings)} now) and shown on your Earnings page.` }] : []),
  ];

  const pay = async () => {
    if (busy || !complete || !pack) return;
    setBusy(true);
    setError("");
    try {
      const answer = await boostsApi.buy(slug, {
        ...(store ? { kind: "store" as const } : { productId }), packageId, seenPrice: pack.price, seenDays: pack.days, seenPlaces: placesOf(kind, pack.places), method, ...(method === "momo" && { phone: phone.trim(), network }),
      });
      if (answer.state === "failed") setError(answer.message);
      else { onAnswer(answer); onClose(); }
    } catch (failure) {
      setError(errorMessage(failure, "Unable to buy this boost"));
    } finally {
      setBusy(false);
      onDone();
    }
  };

  const changed = pack ? changedSince(kind, pack, last, money) : "";
  const target = store ? storeName : product?.name ?? "";
  const step = (index: number) => (store ? index - 1 : index);
  const facts: [string, string][] = pack ? [
    ["Plan", pack.name],
    [store ? "Store" : "Product", target],
    ["Shown in", placeLabel(kind, pack.places)],
    ["Runs for", plural(pack.days, "day")],
    ["Starts", "As soon as your payment arrives"],
    ["Ends", `About ${date(expectedEnd(pack.days))}, if you pay today`],
    ["You pay with", method === "momo" ? `${NETWORKS.find((entry) => entry.value === network)?.label ?? "Mobile money"}, ${phone.trim()}` : "Your earnings"],
  ] : [];

  return (
    <FormDialog wide title={review ? "Check your boost" : store ? "Boost your store" : "Boost a product"} busy={busy} error={error} disabled={!complete || (review && !canPay)} onClose={onClose}
      onSubmit={() => { if (review) void pay(); else { setError(""); setReview(true); } }}
      submitLabel={review && pack ? `Pay ${money(pack.price)}` : "Continue"}
      description={pack && !review ? <><strong>{pack.name}</strong>: {money(pack.price)} for {plural(pack.days, "day")}. One-time payment.</> : undefined}>
      {!pack && <Notice>This plan is no longer on sale. Close this and choose another.</Notice>}
      {pack && changed && <Notice tone="info">{changed}</Notice>}
      {pack && !review && <>
        {!store && <>
          <TextField label="1. Choose the product" value={find} onChange={setFind} max={60} placeholder="Type to find a product"
            hint={free.length > SHOWN ? `Showing ${matches.length} of ${free.length}. Type part of the name to find another.` : "Only products that are live in the store and in stock can be boosted."} />
          {listed.length ? <RadioList label="Product" value={productId} onChange={setProductId}
            choices={listed.map((entry) => ({ value: entry._id, label: entry.name, hint: `${money(entry.price)} per ${entry.unit} · ${entry.stock} in stock` }))} />
            : <p className={ui.hint}>{free.length ? "No product matches. Check the spelling." : "You have no product to boost: add stock to a live product, or wait for a running boost to end."}</p>}
        </>}
        <RadioList label={`${step(2)}. Choose how to pay`} value={method} onChange={setMethod} choices={payChoices} />
        {short && <Notice>GreenFarm holds {money(earnings ?? 0)} for you, less than {money(pack.price)}.{data.payWith.momo ? " Pay with mobile money instead." : ""}</Notice>}
        {method === "momo" && <>
          <RadioList label={`${step(3)}. Your mobile money network`} value={network} onChange={setNetwork} choices={NETWORKS} />
          <TextField label={`${step(4)}. Your mobile money number`} type="tel" value={phone} onChange={setPhone} max={20} placeholder="e.g. 024 123 4567"
            hint="The request goes to this phone. Keep it with you, and never tell anyone your PIN." />
        </>}
      </>}
      {pack && review && (
        <div ref={summary} tabIndex={-1} className={styles.review} role="group" aria-label="Your boost">
          <dl className={pages.factList}>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
          <p className={styles.total}><span>You pay once</span><strong>{money(pack.price)}</strong></p>
          <p className={ui.hint}>{method === "momo" ? "A request comes to your phone. Your boost starts after you approve it with your PIN." : "The money is taken from your earnings and your boost starts at once."} It doesn't renew by itself.</p>
          <button type="button" className={`${ui.button} ${ui.ghost}`} disabled={busy} onClick={() => { setError(""); setReview(false); }}><ArrowLeftIcon size={16} aria-hidden /> Change something</button>
        </div>
      )}
    </FormDialog>
  );
}
