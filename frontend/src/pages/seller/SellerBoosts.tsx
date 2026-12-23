/**
 * Seller "Boosts" page (/seller/:slug/boosts): paid plans that show a product in Sponsored Products (a Product Boost), or
 * the whole store in its own "<Store> Official Store" row (an Official Store advert), both on the home page.
 * Module: pages/seller. Parent: SellerLayout (SellerGate: catalog:read). Every member sees it; only the owner
 * (payouts:write) pays, and only while the business can sell.
 *
 * Boost Products and Boost Store each have their own price cards (components/admin/BoostPackageCard.tsx; ?type=store opens
 * the second). Select Plan opens BoostPurchaseDialog.tsx: the product, how to pay, a summary, then the payment. When a
 * kind can't be bought now the page says why (utils/boostPackages.ts).
 * A mobile money request waits for the owner's PIN on their phone; this page asks the server every 15 seconds while
 * one waits (at most 12 minutes, only while the page is in view) and shows a box for a one-time code when the network
 * sends one. The packages and prices come from the server, which checks everything again.
 * The owner can take adverts that are over off this list, after a question; GreenFarm keeps them.
 * API: frontApisRoute/boosts.ts.
 */
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { MegaphoneIcon, StoreIcon, Trash2Icon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import DataTable, { type Column } from "../../components/admin/DataTable";
import Badge from "../../components/admin/Badge";
import BoostPackageCard, { PackageGrid } from "../../components/admin/BoostPackageCard";
import { ConfirmDialog } from "../../components/admin/Modal";
import { ErrorState, LoadingState, Notice } from "../../components/admin/States";
import toast, { errorMessage } from "../../components/toast/toast";
import ui from "../../components/admin/ui.module.css";
import { advertName, BOOST_STATUS, boostsApi, type BoostAnswer, type BoostKind, type ProductBoost } from "../../frontApisRoute/boosts";
import { BOOST_COVERS, boostBlocked, openProductBoosts, packageBenefits } from "../../utils/boostPackages";
import { useResource } from "../../hooks/useResource";
import { date, money, plural } from "../admin/lib/format";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import { sellerReady } from "./lib/navigation";
import BoostPurchaseDialog from "./BoostPurchaseDialog";
import layout from "./SellerLayout.module.css";
import styles from "./SellerBoosts.module.css";

const CHECK_EVERY_MS = 15_000;
const CHECK_FOR_MS = 12 * 60_000;
/** Adverts that are over: the owner may take these off the list. */
const OVER: ProductBoost["status"][] = ["ended", "failed", "cancelled", "stopped"];

/** The two services, each with its own packages. */
const KINDS: { kind: BoostKind; icon: typeof StoreIcon; title: string; text: string }[] = [
  { kind: "product", icon: MegaphoneIcon, title: "Boost Products", text: "Promote one product to more customers." },
  { kind: "store", icon: StoreIcon, title: "Boost Store", text: "Promote your complete GreenFarm store." },
];

/** Tells the seller what happened, in the right colour. */
function announce(answer: Pick<BoostAnswer, "state" | "message">) {
  if (answer.state === "failed") toast.error(answer.message);
  else if (answer.state === "active") toast.success(answer.message);
  else toast.info(answer.message);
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
  const [query, setQuery] = useSearchParams();
  const kind: BoostKind = query.get("type") === "store" ? "store" : "product";
  /** The plan being bought. */
  const [buying, setBuying] = useState<string | null>(null);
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
  const packages = kind === "store" ? data.storePackages : data.packages;
  const blocked = boostBlocked(data, kind, { owner, ready: sellerReady(seller) });
  const columns: Column<ProductBoost>[] = [
    { key: "product", header: "Advert", primary: true, render: (boost) => <div className={ui.cellStack}><span className={ui.cellPrimary}>{advertName(boost)}</span><span className={ui.cellSecondary}>{boost.kind === "store" ? "Official Store advert" : "Product Boost"} · {boost.package.name}, {plural(boost.package.days, "day")}</span></div> },
    { key: "status", header: "Status", render: (boost) => <Badge tone={BOOST_STATUS[boost.status].tone}>{BOOST_STATUS[boost.status].label}</Badge> },
    { key: "when", header: "Shown", render: (boost) => boost.startsAt && boost.endsAt ? `${date(boost.startsAt)} to ${date(boost.endsAt)}` : "–" },
    { key: "paid", header: "Paid", align: "right", render: (boost) => <div className={ui.cellStack}><strong className={ui.num}>{money(boost.package.price)}</strong><span className={ui.cellSecondary}>{boost.payment.method === "earnings" ? "From earnings" : `Mobile money ${boost.payment.phone ?? ""}`}</span></div> },
    { key: "note", header: "Note", render: (boost) => boost.note ? <span className={ui.cellSecondary}>{boost.note}</span> : "–" },
    ...(owner ? [{ key: "actions", header: "", render: (boost: ProductBoost) => OVER.includes(boost.status) && <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} aria-label={`Remove the advert for ${advertName(boost)}`} onClick={() => setRemoving(boost)}><Trash2Icon size={16} aria-hidden /> Remove</button> }] : []),
  ];

  return (
    <div className={layout.page}>
      <PageHeader title="Boost Your Business" description="Get more visibility for your products and store with GreenFarm promotional packages." />

      <div className={styles.kinds} role="group" aria-label="What to boost">
        {KINDS.map(({ kind: value, icon: Icon, title, text }) => (
          <button key={value} type="button" className={styles.kind} aria-pressed={value === kind} onClick={() => setQuery(value === "store" ? { type: "store" } : {}, { replace: true })}>
            <span className={styles.kindIcon} aria-hidden="true"><Icon /></span>
            <span className={styles.kindText}><strong>{title}</strong><span>{text}</span></span>
          </button>
        ))}
      </div>

      {waiting.length > 0 && <Panel title="Waiting for your payment" description="Finish the payment on your phone.">
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{waiting.map((boost) => <Waiting key={boost._id} slug={seller.slug} boost={boost} owner={owner} onChange={reload} />)}</ul>
      </Panel>}

      <section className={styles.plans} aria-labelledby="boost-plans">
        <h2 id="boost-plans" className={styles.plansTitle}>{kind === "store" ? "Store Boost plans" : "Product Boost plans"}</h2>
        {blocked && <Notice tone="info">{blocked}</Notice>}
        {packages.length > 0
          ? <PackageGrid label={kind === "store" ? "Store Boost plans" : "Product Boost plans"}>{packages.map((pack) => (
            <BoostPackageCard key={pack._id} pack={pack} covers={BOOST_COVERS[kind]} benefits={packageBenefits(kind)} blocked={!!blocked} onSelect={() => setBuying(pack._id)} />
          ))}</PackageGrid>
          : data.enabled && <Notice tone="info">There are no {kind === "store" ? "Store" : "Product"} Boost plans on sale yet.</Notice>}
      </section>

      <Panel flush title="Your boosts" description="Newest first.">
        <DataTable label="Boosts" columns={columns} rows={data.boosts} rowKey={(boost) => boost._id}
          empty={{ icon: MegaphoneIcon, title: "No boosts yet", text: blocked ? undefined : "Select a plan above to get started." }} />
      </Panel>
      <ConfirmDialog open={!!removing} title={`Remove the advert for ${removing ? advertName(removing) : ""}?`} confirmLabel="Remove" busy={busy}
        message="It leaves your list and you can't bring it back. GreenFarm keeps its record. No money is sent back." onClose={() => setRemoving(null)} onConfirm={() => { if (removing) void remove(removing); }} />

      <Panel title="How boosts work" icon={MegaphoneIcon}>
        <ol className={styles.steps}>
          <li>Select a plan. The price is fixed, and you see everything again before you pay.</li>
          <li>Pay with mobile money, or from earnings GreenFarm holds for you. GreenFarm never asks for your PIN.</li>
          <li>Your boost starts as soon as the payment arrives. Shoppers see it marked "Sponsored".</li>
          <li>It ends by itself after the days you paid for. Nothing is charged again.</li>
        </ol>
        <p className={ui.hint} style={{ marginBottom: 0 }}>A product that is out of stock isn't shown until you add stock, and its days keep counting. You have {openProductBoosts(data)} of {data.maxPerSeller} product boosts running or waiting, and a store can have one at a time.</p>
      </Panel>
      {buying && <BoostPurchaseDialog slug={seller.slug} storeName={seller.name} data={data} kind={kind} packageId={buying} onClose={() => setBuying(null)} onDone={reload} onAnswer={announce} />}
    </div>
  );
}
