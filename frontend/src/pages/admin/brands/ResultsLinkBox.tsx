/**
 * ResultsLinkBox: the brand's private results page, for staff: email its link again, or cancel the link and make a new
 * one when it reached the wrong person. Module: pages/admin/brands. Used by CampaignDialog for paid adverts.
 * The brand gets the link by itself when its advert starts and again when it has ended. A new link isn't emailed until
 * someone presses Send: the address may be the wrong person's. Whoever has the link sees the numbers of that one advert.
 * Props: campaign, onChanged. State: the last answer (the link), and whether replacing is being asked about.
 */
import { useState } from "react";
import { LinkIcon, SendIcon } from "lucide-react";
import { Notice } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import { brandsApi, type Campaign, type ResultsLinkAnswer } from "../../../frontApisRoute/brands";
import { useSubmit } from "../../../hooks/useSubmit";
import { date } from "../lib/format";
import CopyLink from "./CopyLink";
import styles from "./brands.module.css";

export default function ResultsLinkBox({ campaign, onChanged }: { campaign: Campaign; onChanged: () => void }) {
  const [answer, setAnswer] = useState<(ResultsLinkAnswer & { replaced: boolean }) | null>(null);
  const [asking, setAsking] = useState(false);
  const { busy, error, submit } = useSubmit("Unable to get the link");
  const run = (action: typeof brandsApi.sendResultsLink) => { void submit(() => action(campaign._id), (result) => { setAnswer({ ...result, replaced: action === brandsApi.newResultsLink }); setAsking(false); onChanged(); }); };
  /** What happened to the link, and what is left to do. */
  const said = ({ emailed, replaced, to }: NonNullable<typeof answer>) => emailed ? `We are emailing the link to ${to}. You can also send it yourself.`
    : replaced ? `The old link no longer works. This new one isn't emailed yet: copy it, or press Send if ${to || "the brand's address"} is right.` : "Email isn't set up, so send this link to the brand yourself.";
  const sent = campaign.endMailAt ?? campaign.liveMailAt;
  return (
    <section className={styles.results} aria-labelledby="results-link">
      <h3 id="results-link" className={ui.label}>The brand's own results page</h3>
      <p className={ui.cellSecondary}>The brand sees how its advert is doing on a private page, without an account. We email the link by ourselves when the advert starts and when it has ended.{sent && ` Last sent by itself on ${date(sent, true)}.`}</p>
      {error && <Notice tone="error">{error}</Notice>}
      {answer && (answer.link ? <>
        <Notice tone={answer.emailed ? "info" : "warning"}>{said(answer)}</Notice>
        <CopyLink link={answer.link} name="Results link" />
      </> : <Notice tone="error">The link can't be made: the site's public address isn't set up.</Notice>)}
      {asking ? <>
        <Notice tone="warning">The link the brand has now stops working at once. Do this when it reached the wrong person.</Notice>
        <div className={styles.buttons}>
          <button type="button" className={`${ui.button} ${ui.danger}`} disabled={busy} onClick={() => run(brandsApi.newResultsLink)}>Cancel it and make a new one</button>
          <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy} onClick={() => setAsking(false)}>Keep the link</button>
        </div>
      </> : <div className={styles.buttons}>
        <button type="button" className={`${ui.button} ${ui.secondary}`} disabled={busy} onClick={() => run(brandsApi.sendResultsLink)}><SendIcon aria-hidden="true" /> Send the results link</button>
        <button type="button" className={`${ui.button} ${ui.ghost}`} disabled={busy} onClick={() => setAsking(true)}><LinkIcon aria-hidden="true" /> Cancel this link</button>
      </div>}
    </section>
  );
}
