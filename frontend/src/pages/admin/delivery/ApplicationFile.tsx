/**
 * ApplicationFile: everything one person sent to become a delivery partner, what to check, and what the office may do
 * next: approve, reject, suspend, reactivate (through ReviewDialog) and, for an approved person who lost their code, a
 * new activation code (asked first). Module: pages/admin/delivery.
 * It is a window on Delivery Partners and on small screens (onClose is given), and a panel beside the list on Delivery
 * Applications (no onClose). Staff who may only look see no buttons; the server checks every request again.
 * Props: id, need (orders and riders in each region, for the checks), onChanged, onClose.
 * API: deliveryAdminApi application, review and activationCode.
 */
import { useState } from "react";
import { BanIcon, CheckIcon, CircleAlertIcon, CircleCheckIcon, KeyRoundIcon, LoaderCircleIcon, PhoneIcon, RotateCcwIcon, XIcon } from "lucide-react";
import toast, { errorMessage } from "../../../components/toast/toast";
import Modal, { ConfirmDialog } from "../../../components/admin/Modal";
import { ApplicationStatusBadge } from "../../../components/admin/Badge";
import { ErrorState, LoadingState, Notice } from "../../../components/admin/States";
import { useAdminAuth } from "../../../context/AdminAuthContext";
import { adminCan } from "../../../frontApisRoute/auth";
import { deliveryAdminApi, type ApplicationDetail, type ApplicationStatus, type AreaNeed } from "../../../frontApisRoute/delivery";
import { useResource } from "../../../hooks/useResource";
import { AVAILABILITY_LABEL, ID_LABEL, TRANSPORT_LABEL, ageFrom } from "../../../utils/delivery";
import ReviewDialog from "../components/ReviewDialog";
import { applicationChecks, initials, successRate } from "../lib/deliveryPage";
import { date, number } from "../lib/format";
import ui from "../../../components/admin/ui.module.css";
import styles from "./people.module.css";

function Facts({ title, facts }: { title: string; facts: [string, string][] }) {
  return <section className={styles.facts}><h3>{title}</h3><dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd data-empty={!value || undefined}>{value || "Not given"}</dd></div>)}</dl></section>;
}

/** The file itself, without its buttons. */
function File({ person, need, code }: { person: ApplicationDetail; need: AreaNeed[] | undefined; code: string }) {
  const { applicationStatus: status, fullName } = person, rate = successRate(person);
  const checks = status === "Pending" ? applicationChecks(person, need?.find(({ region }) => region === person.region)) : [];
  return (
    <div className={styles.file}>
      <div className={styles.standing}>
        <ApplicationStatusBadge status={status} activated={person.accountActivated} />
        {person.approvedAt && <span>Partner since {date(person.approvedAt)}</span>}
        {(status === "Approved" || status === "Suspended") && <span>{number(person.activeDeliveries)} with them now, {number(person.completedDeliveries)} delivered{rate !== null && `, ${rate}% reached the customer`}</span>}
      </div>
      {person.before && <Notice tone="warning">{fullName} applied before, on {date(person.before.appliedAt)}, and was turned down{person.before.reason ? <>: “{person.before.reason}”</> : " without a reason"}. Check that this is solved now.</Notice>}
      {status === "Approved" && !person.accountActivated && !code && (
        <Notice tone="info">Approved, but {fullName} hasn't activated their account yet, so they can't sign in or be given deliveries. They activate at /delivery-partner/status with their email and reference code.</Notice>)}
      {code && <Notice tone="info">New activation code: <strong className={`${ui.mono} ${styles.code}`}>{code}</strong>. Give it to {fullName} along with their email ({person.email}). It won't be shown again.</Notice>}
      {status === "Rejected" && person.rejectionReason && <p className={styles.reason}><b>Why it was rejected</b>{person.rejectionReason}</p>}
      {status === "Suspended" && person.suspensionReason && <p className={styles.reason}><b>Why they are suspended</b>{person.suspensionReason}</p>}

      {checks.length > 0 && <section className={styles.checks}><h3>Before you decide</h3>
        <ul>{checks.map(({ fine, text }) => <li key={text} data-fine={fine || undefined}>{fine ? <CircleCheckIcon aria-label="Fine" /> : <CircleAlertIcon aria-label="Ask about this" />}{text}</li>)}</ul></section>}
      {person.notes && <blockquote className={styles.notes}><b>In their own words</b>{person.notes}</blockquote>}
      <div className={styles.factGrid}>
        <Facts title="Transport" facts={[["Goes by", TRANSPORT_LABEL[person.transportType]], ["Vehicle", person.vehicleType], ["Registration", person.vehicleRegistration], ["Driver's licence", person.licenseNumber]]} />
        <Facts title="Where they live" facts={[["Region", person.region], ["City / area", person.city], ["Address", person.address], ["GhanaPost GPS", person.digitalAddress]]} />
        <Facts title="About them" facts={[["Email", person.email], ["Phone", person.phone], ["Date of birth", `${date(person.dateOfBirth)} (${ageFrom(person.dateOfBirth)})`], ["Can work", AVAILABILITY_LABEL[person.availability]]]} />
        <Facts title="Identity and emergency" facts={[["ID type", ID_LABEL[person.idType]], ["ID number", person.idNumber], ["Emergency contact", person.emergencyContact.name], ["Their phone", person.emergencyContact.phone]]} />
      </div>
      {person.statusHistory.length > 0 && <section className={styles.history}><h3>What happened so far</h3>
        <ol>{[...person.statusHistory].reverse().map((step, index) => <li key={`${step.at}-${index}`}><b>{step.status}</b><span>{[step.note, step.by === "applicant" ? "by the applicant" : `by ${step.by}`, date(step.at, true)].filter(Boolean).join(" · ")}</span></li>)}</ol></section>}
    </div>
  );
}

interface Props { id: string; need?: AreaNeed[] | undefined; onChanged: () => void; onClose?: () => void }

export default function ApplicationFile({ id, need, onChanged, onClose }: Props) {
  const { admin } = useAdminAuth(), canChange = adminCan(admin, "delivery:write");
  const detail = useResource(`application:${id}`, () => deliveryAdminApi.application(id), id);
  const [action, setAction] = useState<ApplicationStatus | null>(null);
  const [asking, setAsking] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [code, setCode] = useState("");
  const person = detail.data?.application, status = person?.applicationStatus;

  // For an approved person who lost their reference code. Shown once; read it to them by phone.
  const issueCode = async () => {
    setIssuing(true);
    try {
      setCode((await deliveryAdminApi.activationCode(id)).reference);
    } catch (error) {
      toast.error(errorMessage(error, "Unable to issue a code"));
    } finally {
      setIssuing(false);
      setAsking(false);
    }
  };

  const buttons = person && canChange && <>
    {status === "Pending" && <>
      <button type="button" className={`${ui.button} ${ui.dangerOutline}`} onClick={() => setAction("Rejected")}><XIcon aria-hidden="true" /> Reject</button>
      <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setAction("Approved")}><CheckIcon aria-hidden="true" /> Approve</button></>}
    {status === "Approved" && !person.accountActivated && !code && <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => setAsking(true)} disabled={issuing}>
      {issuing ? <LoaderCircleIcon className={ui.spin} aria-hidden="true" /> : <KeyRoundIcon aria-hidden="true" />} New activation code</button>}
    {status === "Approved" && <button type="button" className={`${ui.button} ${ui.dangerOutline}`} onClick={() => setAction("Suspended")}><BanIcon aria-hidden="true" /> Suspend</button>}
    {status === "Suspended" && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setAction("Approved")}><RotateCcwIcon aria-hidden="true" /> Reactivate</button>}
  </>;
  const body = detail.error && !person ? <ErrorState message={detail.error} onRetry={detail.reload} /> : !person ? <LoadingState label="Opening the application" /> : <File person={person} need={need} code={code} />;
  const applied = person && `Applied ${date(person.createdAt, true)}`;

  return (
    <>
      {onClose ? (
        <Modal open={!action} wide onClose={onClose} title={person?.fullName ?? "Delivery partner"} description={applied}
          footer={<><button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose}>Close</button>{buttons}</>}>{body}</Modal>
      ) : (
        <article className={styles.desk} aria-label={person?.fullName ?? "Application"}>
          {person && <header><span className={styles.bigFace} aria-hidden="true">{initials(person.fullName)}</span>
            <div><h2>{person.fullName}</h2><p>{applied}</p></div>
            <a href={`tel:${person.phone.replace(/[^\d+]/g, "")}`}><PhoneIcon aria-hidden="true" />{person.phone}</a></header>}
          <div className={styles.deskBody}>{body}</div>
          {buttons && status !== "Rejected" && <footer>{buttons}</footer>}
        </article>
      )}
      <ConfirmDialog open={asking && !!person} title={`New activation code for ${person?.fullName ?? "this person"}?`} message="Their old code stops working. The new one is shown once, here." confirmLabel="Issue new code" tone="primary"
        busy={issuing} onConfirm={() => { void issueCode(); }} onClose={() => setAsking(false)} />
      {action && person && <ReviewDialog partner={person} action={action} onClose={() => setAction(null)} onDone={() => { setAction(null); detail.reload(); onChanged(); }} />}
    </>
  );
}
