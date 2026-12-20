/**
 * The seller agreements (/seller/:slug/agreements). Module: pages/seller. Parent: SellerLayout (open to every member, and
 * while suspended). When GreenFarm changes the wording, the owner reads and accepts the new one here; nothing in the shop
 * stops meanwhile. Other members can read everything but not accept.
 *
 * State: the ticked agreements. Hooks: useSellerWorkspace, useResource (scoped to the business), useSubmit.
 * API: GET and POST /api/vendors/:slug/agreements. The server checks the owner and the version of each agreement.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckIcon, LoaderCircleIcon } from "lucide-react";
import PageHeader from "../../components/admin/PageHeader";
import Panel from "../../components/admin/Panel";
import Badge from "../../components/admin/Badge";
import { ErrorState, LoadingState, Notice } from "../../components/admin/States";
import ui from "../../components/admin/ui.module.css";
import { sellerApi, type SellerAgreementState } from "../../frontApisRoute/vendors";
import { useResource } from "../../hooks/useResource";
import { useSubmit } from "../../hooks/useSubmit";
import pages from "../admin/pages.module.css";
import { date, plural } from "../admin/lib/format";
import { useSellerWorkspace } from "./lib/SellerWorkspace";
import styles from "./SellerLayout.module.css";

const Points = ({ agreement }: { agreement: SellerAgreementState }) => (
  <ul className={styles.agreementPoints}>{agreement.points.map((point) => <li key={point}>{point}</li>)}</ul>
);

export default function SellerAgreements() {
  const { seller, reload: reloadSeller } = useSellerWorkspace();
  const { data, error, reload } = useResource(`seller-agreements:${seller.slug}`, () => sellerApi.agreements(seller.slug), seller.slug);
  const [ticked, setTicked] = useState<string[]>([]);
  const { busy, error: problem, submit } = useSubmit("Unable to save your acceptance");
  if (!data) return error ? <ErrorState message={error} onRetry={reload} /> : <LoadingState label="Loading the agreements" />;

  const open = data.agreements.filter((agreement) => !agreement.acceptedAt), accepted = data.agreements.filter((agreement) => agreement.acceptedAt);
  const left = open.filter((agreement) => !ticked.includes(agreement.key)).length;
  const save = () => submit(() => sellerApi.acceptAgreements(seller.slug, open.map(({ key, version }) => ({ key, version }))), () => { reload(); reloadSeller(); });
  return (
    <div className={styles.page}>
      <PageHeader title="Agreements" description={`What ${seller.name} and GreenFarm promise each other.`} />
      {open.length > 0 && <>
        <Notice tone={data.canAccept ? "warning" : "info"}>{data.canAccept
          ? <>{plural(open.length, "agreement")} {open.length === 1 ? "is" : "are"} new or changed. Read each one and tick it, then press the button at the bottom. You decide whether to continue selling; if you have questions, contact GreenFarm first.</>
          : <>{plural(open.length, "agreement")} {open.length === 1 ? "is" : "are"} new or changed. Only the owner of the business can accept.</>}</Notice>
        {open.map((agreement) => (
          <Panel key={agreement.key} id={`agreement-${agreement.key}`} title={agreement.title} description={agreement.summary} actions={<Badge tone="warning">New</Badge>}>
            <div className={pages.stack16}>
              <Points agreement={agreement} />
              {data.canAccept && <label className={pages.choice}>
                <input type="checkbox" checked={ticked.includes(agreement.key)} disabled={busy}
                  onChange={(event) => setTicked((current) => event.target.checked ? [...current, agreement.key] : current.filter((key) => key !== agreement.key))} />
                <span className={pages.choiceMain}>I have read “{agreement.title}” and I accept it</span>
              </label>}
            </div>
          </Panel>
        ))}
        {problem && <Notice tone="error">{problem}</Notice>}
        {data.canAccept && <div className={pages.inlineStatus} style={{ flexWrap: "wrap" }}>
          <button type="button" className={`${ui.button} ${ui.primary}`} disabled={left > 0 || busy} onClick={() => { void save(); }}>{busy ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <CheckIcon aria-hidden="true" />} {busy ? "Saving…" : "Accept the agreements"}</button>
          <span className={ui.hint} role="status">{left ? `${plural(left, "agreement")} still to tick.` : "You accept for the whole business."}</span>
        </div>}
      </>}
      {accepted.length > 0 && <Panel title={open.length ? "Already accepted" : "You accepted every agreement"} description="Open one to read it again.">
        <div className={pages.stack16}>
          {accepted.map((agreement) => <details key={agreement.key}>
            <summary className={styles.agreementSummary}><span className={ui.cellPrimary}>{agreement.title}</span> <span className={ui.cellSecondary}>Accepted {date(agreement.acceptedAt!)}</span></summary>
            <Points agreement={agreement} />
          </details>)}
        </div>
      </Panel>}
      <p className={ui.hint}>The full seller terms are on the <Link to="/sell/terms" target="_blank" rel="noopener" className={pages.textLink}>seller terms page</Link>.</p>
    </div>
  );
}
