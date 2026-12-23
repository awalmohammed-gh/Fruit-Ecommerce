/**
 * Seller "Boosts" page (/seller/:slug/boosts, 2026-12-22): pay to show a product in Sponsored Products on the home page
 * (a Product Boost), or the whole store in its own "<Store> Official Store" row there (an Official Store advert).
 * Module: pages/seller. Parent: SellerLayout (SellerGate: catalog:read). Every member sees the boosts; only the owner
 * (payouts:write) pays, and only while the business can sell.
 *
 * The form keeps every choice in view (no drop-down lists), with a direction under each step: the product (Product
 * Boosts only), how long, how to pay (mobile money to the owner's phone, or from earnings GreenFarm holds), the
 * network and number. Both kinds use the same form and are paid the same way.
 * A mobile money request waits for the owner's PIN on their phone; this page asks the server every 15 seconds while
 * one waits (at most 12 minutes, only while the page is in view) and shows a box for a one-time code when the network
 * sends one. Prices come from the server's packages; the server checks everything again.
 * The owner can take adverts that are over off this list, after a question; GreenFarm keeps them.
 * API: frontApisRoute/boosts.ts.
 */
import { useEffect, useMemo, useState } from "react";
import { MegaphoneIcon, SmartphoneIcon, StoreIcon, Trash2Icon, WalletIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Badge from "../../components/admin/Badge";
import FormDialog, { RadioList, TextField } from "../../components/admin/FormDialog";
import { ConfirmDialog } from "../../components/admin/Modal";
import { ErrorState, LoadingState, Notice } from "../../components/admin/States";
import toast, { errorMessage } from "../../components/toast/toast";
import ui from "../../components/admin/ui.module.css";
import { advertName, BOOST_STATUS, boostsApi, type BoostAnswer, type ProductBoost, type SellerBoosts as Boosts } from "../../frontApisRoute/boosts";
import { useResource } from "../../hooks/useResource";
import { date, money, plural } from "../admin/lib/format";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import { sellerReady } from "./lib/navigation";
import styles from "./SellerLayout.module.css";

const NETWORKS = [{ value: "mtn", label: "MTN MoMo" }, { value: "vod", label: "Telecel Cash" }, { value: "atl", label: "AirtelTigo Money" }] as const;
const CHECK_EVERY_MS = 15_000;
const CHECK_FOR_MS = 12 * 60_000;
/** Products listed in the form at once; the search box finds the others. */
const SHOWN = 30;
/** Adverts that are over: the owner may take these off the list. */
const OVER: ProductBoost["status"][] = ["ended", "failed", "cancelled", "stopped"];

/** Tells the seller what happened, in the right colour. */
function announce(answer: Pick<BoostAnswer, "state" | "message">) {
  if (answer.state === "failed") toast.error(answer.message);
  else if (answer.state === "active") toast.success(answer.message);
  else toast.info(answer.message);
}

/** The buying form. kind "store": an Official Store advert (no product step, the store packages). */
function BuyDialog({ slug, data, kind, onClose, onDone }: { slug: string; data: Boosts; kind: "product" | "store"; onClose: () => void; onDone: () => void }) {
  const store = kind === "store";
  const packages = store ? data.storePackages : data.packages;
  const [find, setFind] = useState("");
  const [productId, setProductId] = useState("");
  const [packageId, setPackageId] = useState(packages.length === 1 ? packages[0]!._id : "");
  const [method, setMethod] = useState<"momo" | "earnings" | "">(data.payWith.momo && data.payWith.earnings === null ? "momo" : "");
  const [network, setNetwork] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const free = data.products.filter((product) => !product.boosted);
  const matches = useMemo(() => {
    const words = find.trim().toLowerCase();
    return (words ? free.filter((product) => product.name.toLowerCase().includes(words)) : free).slice(0, SHOWN);
  }, [find, free]);
  // The chosen product stays listed even when the search no longer matches it.
  const chosenProduct = free.find((product) => product._id === productId);
  const listed = chosenProduct && !matches.includes(chosenProduct) ? [chosenProduct, ...matches] : matches;
  const chosenPackage = packages.find((entry) => entry._id === packageId);
  const earnings = data.payWith.earnings;
  const earningsShort = earnings !== null && !!chosenPackage && earnings < chosenPackage.price;
  const payChoices = [
    ...(data.payWith.momo ? [{ value: "momo" as const, label: "Mobile money", hint: "A request comes to your phone. Approve it with your mobile money PIN." }] : []),
    ...(earnings !== null ? [{ value: "earnings" as const, label: "From my earnings", hint: `Taken from money GreenFarm holds for you (${money(earnings)} now) and shown on your Earnings page.` }] : []),
  ];
  const complete = (store || !!productId) && !!chosenPackage && !!method && !(method === "earnings" && earningsShort) && (method !== "momo" || (!!network && phone.replace(/\D/g, "").length >= 10));

  const send = async () => {
    if (busy || !complete) return;
    setBusy(true);
    setError("");
    try {
      const answer = await boostsApi.buy(slug, { ...(store ? { kind: "store" as const } : { productId }), packageId, method, ...(method === "momo" && { phone: phone.trim(), network }) });
      if (answer.state === "failed") { setError(answer.message); onDone(); return; }
      announce(answer);
      onDone();
      onClose();
    } catch (failure) {
      setError(errorMessage(failure, store ? "Unable to buy this advert" : "Unable to buy this boost"));
    } finally {
      setBusy(false);
    }
  };

  // Steps are numbered in order; the store advert has no product step.
  const step = (index: number) => (store ? index - 1 : index);
  return (
    <FormDialog wide title={store ? "Advertise your store" : "Boost a product"} busy={busy} error={error} disabled={!complete} onClose={onClose} onSubmit={() => { void send(); }}
      submitLabel={chosenPackage ? `Pay ${money(chosenPackage.price)}` : "Pay"}
      description={store
        ? "Your store gets its own row on the GreenFarm home page, titled with your business name and \"Official Store\" and marked Sponsored, showing your products that are in stock, with a link to your shop. It runs for the days you pay for and starts as soon as GreenFarm receives the payment. When several stores have paid, they take turns."
        : "Your product is shown in Sponsored Products on the GreenFarm home page, marked Sponsored, for the days you pay for. It starts as soon as GreenFarm receives the payment."}>
      {!store && <>
      <TextField label="1. Choose the product" value={find} onChange={setFind} max={60} disabled={busy} placeholder="Type to find a product"
        hint={free.length > SHOWN ? `Showing ${Math.min(SHOWN, matches.length)} of ${free.length}. Type part of the name to find another.` : "Only products that are live in the store and in stock can be boosted."} />
      {listed.length ? <RadioList label="Product" value={productId} onChange={setProductId} disabled={busy}
        choices={listed.map((product) => ({ value: product._id, label: product.name, hint: `${money(product.price)} per ${product.unit} · ${product.stock} in stock` }))} />
        : <p className={ui.hint}>{free.length ? "No product matches. Check the spelling." : "You have no product to boost: add stock to a live product, or wait for a running boost to end."}</p>}
      </>}
      <RadioList label={`${step(2)}. Choose how long`} value={packageId} onChange={setPackageId} disabled={busy}
        choices={packages.map((entry) => ({ value: entry._id, label: `${entry.name}: ${plural(entry.days, "day")}`, hint: money(entry.price) }))} />
      {payChoices.length ? <RadioList label={`${step(3)}. Choose how to pay`} value={method} onChange={setMethod} disabled={busy} choices={payChoices} />
        : <Notice tone="info">No way to pay is open yet. Ask GreenFarm.</Notice>}
      {method === "earnings" && earningsShort && <Notice>GreenFarm holds {money(earnings!)} for you, less than {money(chosenPackage!.price)}. Pay with mobile money instead.</Notice>}
      {method === "momo" && <>
        <RadioList label={`${step(4)}. Your mobile money network`} value={network} onChange={setNetwork} disabled={busy} choices={NETWORKS.map((entry) => ({ ...entry }))} />
        <TextField label={`${step(5)}. Your mobile money number`} type="tel" value={phone} onChange={setPhone} max={20} disabled={busy} placeholder="e.g. 024 123 4567"
          hint="The request goes to this phone. Keep it with you, and never tell anyone your PIN." />
      </>}
    </FormDialog>
  );
}

/** A mobile money request still waiting: what to do, a box for a one-time code, and buttons to check or cancel. */
function Waiting({ slug, boost, owner, onChange }: { slug: string; boost: ProductBoost; owner: boolean; onChange: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const needsCode = boost.payment.paystackStatus === "send_otp";
  const run = async (action: () => Promise<Pick<BoostAnswer, "state" | "message">>) => {
    if (busy) return;
    setBusy(true);
    try { announce(await action()); onChange(); } catch (failure) { toast.error(errorMessage(failure, "Something went wrong. Try again.")); } finally { setBusy(false); }
  };
  return (
    <li className={ui.cellStack} style={{ gap: 8, padding: "12px 0", borderTop: "1px solid var(--admin-border, #e5e7eb)" }}>
      <span className={ui.cellPrimary}>{advertName(boost)}: {boost.package.name}, {money(boost.package.price)}</span>
      <span className={ui.cellSecondary}>{needsCode
        ? `Your network sent a one-time code to ${boost.payment.phone}. Type it below, then approve the request with your PIN.`
        : `Approve the request on ${boost.payment.phone} with your mobile money PIN. This page updates by itself. Not approved within 10 minutes, it stops and nothing is taken.`}</span>
      {owner && <div className={ui.actions} style={{ flexWrap: "wrap" }}>
        {needsCode && <>
          <input className={ui.input} style={{ maxWidth: 160 }} inputMode="numeric" aria-label="One-time code" placeholder="Code" value={code} maxLength={8} disabled={busy} onChange={(event) => setCode(event.target.value)} />
          <button type="button" className={`${ui.button} ${ui.primary}`} disabled={busy || code.replace(/\D/g, "").length < 4} onClick={() => { void run(() => boostsApi.code(slug, boost._id, code)); }}>Send code</button>
        </>}
        <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy} onClick={() => { void run(() => boostsApi.check(slug, boost._id).then((answer) => ({ ...answer, state: answer.state === "active" ? "active" : answer.state === "failed" ? "failed" : "pending" }))); }}>I approved it: check now</button>
        <button type="button" className={`${ui.button} ${ui.ghost}`} disabled={busy} onClick={() => { void run(() => boostsApi.cancel(slug, boost._id).then((answer) => ({ ...answer, state: answer.state === "active" ? "active" : "pending" }))); }}>Cancel request</button>
      </div>}
    </li>
  );
}

export default function SellerBoosts() {
  const { seller } = useSellerWorkspace();
  const { data, error, reload } = useResource(`seller-boosts:${seller.slug}`, () => boostsApi.mine(seller.slug), seller.slug);
  const [buying, setBuying] = useState<"product" | "store" | null>(null);
  const [removing, setRemoving] = useState<ProductBoost | null>(null);
  const [busy, setBusy] = useState(false);
  const owner = seller.permissions.includes("payouts:write");
  const waiting = data?.boosts.filter((boost) => boost.status === "awaiting-payment") ?? [];
  const waitingKey = waiting.map((boost) => boost._id).join(",");

  // While a request waits for the owner's PIN, ask every 15 seconds (only while the page is in view), for 12 minutes.
  useEffect(() => {
    if (!owner || !waitingKey) return;
    let ticks = 0;
    const timer = window.setInterval(() => {
      if (++ticks > CHECK_FOR_MS / CHECK_EVERY_MS) { window.clearInterval(timer); return; }
      if (document.visibilityState !== "visible") return;
      void Promise.all(waitingKey.split(",").map((id) => boostsApi.check(seller.slug, id).catch(() => null))).then((answers) => {
        const changed = answers.filter((answer) => answer && answer.state !== "awaiting-payment");
        changed.forEach((answer) => announce({ state: answer!.state === "active" ? "active" : answer!.state === "failed" ? "failed" : "pending", message: answer!.message }));
        if (changed.length) reload();
      });
    }, CHECK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [owner, waitingKey, seller.slug, reload]);

  const remove = async (boost: ProductBoost) => {
    if (busy) return;
    setBusy(true);
    try {
      toast.success((await boostsApi.remove(seller.slug, boost._id)).message);
      setRemoving(null);
      reload();
    } catch (failure) { toast.error(errorMessage(failure, "Unable to remove this advert")); } finally { setBusy(false); }
  };

  if (!data) return error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading your boosts" />;
  const running = data.boosts.filter((boost) => boost.status === "active" && boost.kind !== "store").length;
  const canBuy = owner && data.enabled && sellerReady(seller) && data.packages.length > 0;
  const canAdvertise = owner && data.enabled && sellerReady(seller) && data.storePackages.length > 0 && data.store.hasProducts && !data.store.advertised;
  const columns: Column<ProductBoost>[] = [
    { key: "product", header: "Advert", primary: true, render: (boost) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{advertName(boost)}</span><span className={ui.cellSecondary}>{boost.kind === "store" ? "Official Store advert" : "Product Boost"} · {boost.package.name}, {plural(boost.package.days, "day")}</span></div> },
    { key: "status", header: "Status", render: (boost) => <Badge tone={BOOST_STATUS[boost.status].tone}>{BOOST_STATUS[boost.status].label}</Badge> },
    { key: "when", header: "Shown", render: (boost) => boost.startsAt && boost.endsAt ? `${date(boost.startsAt)} to ${date(boost.endsAt)}` : "–" },
    { key: "paid", header: "Paid", align: "right", render: (boost) => <div className={ui.cellStack}><strong className={ui.num}>{money(boost.package.price)}</strong><span className={ui.cellSecondary}>{boost.payment.method === "earnings" ? "From earnings" : `Mobile money ${boost.payment.phone ?? ""}`}</span></div> },
    { key: "note", header: "Note", render: (boost) => boost.note ? <span className={ui.cellSecondary}>{boost.note}</span> : "–" },
    ...(owner ? [{ key: "actions", header: "", render: (boost: ProductBoost) => OVER.includes(boost.status) && <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} aria-label={`Remove the advert for ${advertName(boost)}`} onClick={() => setRemoving(boost)}><Trash2Icon size={16} aria-hidden /> Remove</button> }] : []),
  ];

  return (
    <div className={styles.page}>
      <PageHeader title="Boosts" description="Pay to show a product in Sponsored Products, or your whole store in its own Official Store row, on the GreenFarm home page."
        actions={(canBuy || canAdvertise) && <>
          {canBuy && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setBuying("product")}><MegaphoneIcon size={16} aria-hidden /> Boost a product</button>}
          {canAdvertise && <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setBuying("store")}><StoreIcon size={16} aria-hidden /> Advertise my store</button>}
        </>} />
      {!data.enabled && <Notice tone="info">GreenFarm isn't selling boosts right now. Boosts already running keep running until their last day.</Notice>}
      {data.enabled && !owner && <Notice tone="info">Only the owner of the business can pay for a boost. You can see the boosts here.</Notice>}
      {data.enabled && owner && !sellerReady(seller) && <Notice tone="info">Your business must be open for orders to buy a boost.</Notice>}

      <Panel title="How boosts work" icon={MegaphoneIcon}>
        <ul className={ui.cellStack} style={{ gap: 6, margin: 0, paddingLeft: 18 }}>
          <li>Choose one of your products that is live and in stock, how many days, and how to pay. The price is fixed: you see it before you pay.</li>
          <li><SmartphoneIcon size={14} aria-hidden /> <strong>Mobile money:</strong> a request comes to your phone; approve it with your PIN. GreenFarm never asks for your PIN.</li>
          <li><WalletIcon size={14} aria-hidden /> <strong>From your earnings:</strong> taken from money GreenFarm holds for you, and shown on your Earnings page.</li>
          <li>The boost starts as soon as GreenFarm receives the payment. Shoppers see "Sponsored" on the product. It stops showing while the product is out of stock.</li>
          <li>You can have {plural(data.maxPerSeller, "boost")} running or waiting at a time; you have {running} running now.</li>
          <li><StoreIcon size={14} aria-hidden /> <strong>Official Store advert:</strong> your whole store gets its own row on the home page, titled "{seller.name} Official Store", with your products that are in stock and a link to your shop. One at a time; when several stores have paid, they take turns.{data.store.advertised ? " Yours is running or waiting for payment." : !data.store.hasProducts ? " You need at least one live product in stock first." : ""}</li>
        </ul>
        {data.packages.length > 0 && <p className={ui.hint} style={{ marginBottom: 0 }}>Product Boost prices: {data.packages.map((entry) => `${entry.name} (${plural(entry.days, "day")}) ${money(entry.price)}`).join(" · ")}</p>}
        {data.storePackages.length > 0 && <p className={ui.hint} style={{ marginBottom: 0 }}>Official Store prices: {data.storePackages.map((entry) => `${entry.name} (${plural(entry.days, "day")}) ${money(entry.price)}`).join(" · ")}</p>}
      </Panel>

      {waiting.length > 0 && <Panel title="Waiting for your payment" description="Finish the payment on your phone.">
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{waiting.map((boost) => <Waiting key={boost._id} slug={seller.slug} boost={boost} owner={owner} onChange={reload} />)}</ul>
      </Panel>}

      <Panel flush title="Your boosts" description="Newest first.">
        <DataTable label="Boosts" columns={columns} rows={data.boosts} rowKey={(boost) => boost._id}
          empty={{ icon: MegaphoneIcon, title: "No boosts yet", text: canBuy || canAdvertise ? "Boost a product, or advertise your store, to show it on the home page." : undefined }} />
      </Panel>
      <ConfirmDialog open={!!removing} title={`Remove the advert for ${removing ? advertName(removing) : ""}?`} confirmLabel="Remove" busy={busy}
        message="It leaves your list and you can't bring it back. GreenFarm keeps its record. No money is sent back." onClose={() => setRemoving(null)} onConfirm={() => { if (removing) void remove(removing); }} />
      {buying && <BuyDialog slug={seller.slug} data={data} kind={buying} onClose={() => setBuying(null)} onDone={reload} />}
    </div>
  );
}
