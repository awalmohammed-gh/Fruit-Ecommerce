/**
 * Steps 5–7 of the seller onboarding (seller onboarding redesign). Module: seller onboarding.
 * Used only by pages/sellerCenter/SellerApply.tsx.
 *
 *   - VerificationStep: the owner's legal name, ID type and number, and the private documents: the ID (front
 *     required, back recommended for cards), the business registration certificate (required for registered
 *     companies, partnerships and cooperatives that are registered, optional otherwise) and any other supporting
 *     document. Uploads and removals go straight to the server (POST/DELETE …/application/documents).
 *   - AgreementsStep: each GreenFarm seller agreement with its version, a summary and its main points, accepted one
 *     by one. The server records each version and when it was accepted.
 *   - ReviewStep: every section with an Edit button (only the sections GreenFarm asked to change, when it did), the
 *     ID number masked, documents by name and size, and what still needs attention. Submitting happens in the page.
 * Reusable: no. Security: none here; documents never come back with a link, and the server re-checks everything.
 */
import type { ReactNode } from "react";
import { AlertCircleIcon, CheckCircle2Icon, LockIcon, PencilIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { sellerApplicationApi, type SellerAgreement, type SellerApplication } from "../../../frontApisRoute/sellerApplication";
import {
  DOCUMENT_MAX_BYTES, businessTypes, documentLabels, fileSize, idTypes, labelOf, maskIdentifier, needsCertificate, needsMemberCount,
  operationTypes, registrationStatuses, sectionLabels, sections, stepOf,
  type DocumentKind, type FieldErrors, type Section, type VerificationValues,
} from "../../../utils/sellerApplicationForm";
import { DocumentUpload, SelectInput, TextInput } from "./fields";
import { fieldLimits, type WizardValues } from "./values";

/** Step 5: who owns the business, and the private documents that confirm it. */
export function VerificationStep({ values, errors, update, application, onApplication, business }: {
  values: VerificationValues; errors: FieldErrors; update: (patch: Partial<VerificationValues>) => void;
  application: SellerApplication; onApplication: (application: SellerApplication) => void;
  business: WizardValues["business"];
}) {
  const idType = idTypes.find((item) => item.value === values.idType);
  const certificateRequired = needsCertificate(business.type, business.registrationStatus);
  const documents = application.verification.documents;
  const card = values.idType !== "passport";
  const items: { kind: DocumentKind; title: string; text: string; requirement: "Required" | "Optional" | "Recommended" }[] = [
    { kind: "id-front", title: card ? "ID (front)" : "Passport photo page", requirement: "Required",
      text: card ? "A clear photo or scan of the front of the ID, with every corner visible." : "A clear photo or scan of the page with your photo and details." },
    ...(card ? [{ kind: "id-back" as const, title: "ID (back)", requirement: "Recommended" as const, text: "The back of the same ID." }] : []),
    { kind: "business-certificate", title: "Business registration certificate", requirement: certificateRequired ? "Required" : "Optional",
      text: certificateRequired ? "Your certificate from the Office of the Registrar of Companies." : "If your business is registered with the Office of the Registrar of Companies." },
    { kind: "other", title: "Other supporting document", requirement: "Optional",
      text: "For example a FDA permit, a cooperative membership letter or a market stall licence." },
  ];

  return (
    <div className="sc-fields">
      <div className="sc-notice">
        <LockIcon aria-hidden="true" />
        <div>
          <p><strong>Kept private.</strong> GreenFarm uses these details only to confirm who runs the business. Files are stored
            privately; only GreenFarm's seller review team can open them, and they never appear on your shop.</p>
        </div>
      </div>
      <TextInput id="ob-legalName" label="Owner's legal name" value={values.legalName} maxLength={fieldLimits.legalName} autoComplete="name"
        error={errors.legalName} onChange={(legalName) => update({ legalName })} hint="Exactly as it appears on the ID." />
      <div className="sc-field-grid">
        <SelectInput id="ob-idType" label="ID type" placeholder="Choose an ID" value={values.idType} options={idTypes} error={errors.idType}
          onChange={(value) => update({ idType: value })} />
        <TextInput id="ob-idNumber" label="ID number" value={values.idNumber} maxLength={fieldLimits.idNumber} autoCapitalize="characters"
          spellCheck={false} autoComplete="off" error={errors.idNumber} placeholder={idType && idType.value !== "drivers_licence" && idType.value !== "voter_id" ? idType.example : undefined}
          onChange={(idNumber) => update({ idNumber: idNumber.toUpperCase() })}
          hint={idType ? `As printed, e.g. ${idType.example}.` : "Choose the ID type first."} />
      </div>
      <h3 className="ob-subheading">Documents</h3>
      {items.map((item) => (
        <DocumentUpload key={item.kind} id={item.kind} title={item.title} text={item.text} requirement={item.requirement}
          document={documents.find((document) => document.kind === item.kind)} maxBytes={DOCUMENT_MAX_BYTES} error={errors[item.kind]}
          upload={async (file, onProgress) => onApplication((await sellerApplicationApi.uploadDocument(item.kind, file, onProgress)).application)}
          remove={async () => onApplication((await sellerApplicationApi.removeDocument(item.kind)).application)} />
      ))}
    </div>
  );
}

/** Step 6: each seller agreement, accepted on its own. */
export function AgreementsStep({ accepted, onChange, agreements, loadError, onRetry, error }: {
  accepted: string[]; onChange: (accepted: string[]) => void; agreements: SellerAgreement[] | null; loadError: string | null;
  onRetry: () => void; error?: string;
}) {
  if (!agreements) {
    return loadError ? (
      <div className="sc-notice sc-notice-warning" role="alert">
        <p>{loadError}</p>
        <button type="button" className="sc-button sc-button-ghost sc-button-small" onClick={onRetry}>Try again</button>
      </div>
    ) : <p className="sc-hint" role="status">Loading the agreements…</p>;
  }
  const toggle = (key: string, on: boolean) => onChange(on ? [...accepted.filter((item) => item !== key), key] : accepted.filter((item) => item !== key));
  return (
    <div className="sc-fields">
      <p className="sc-hint">
        {accepted.length} of {agreements.length} accepted. The full <Link to="/sell/terms" target="_blank" rel="noopener" className="ob-link">seller terms</Link> open in a new tab.
      </p>
      {agreements.map((agreement) => {
        const checked = accepted.includes(agreement.key);
        const id = `ob-agreement-${agreement.key}`;
        return (
          <section key={agreement.key} className={`ob-agreement${checked ? " is-accepted" : ""}${error && !checked ? " has-error" : ""}`} aria-labelledby={`${id}-title`}>
            <div className="ob-agreement-head">
              <h3 id={`${id}-title`}>{agreement.title}</h3>
              <span className="ob-version">Version {agreement.version}</span>
            </div>
            <p className="sc-hint">{agreement.summary}</p>
            <details className="ob-agreement-points">
              <summary>Read the main points</summary>
              <ul>{agreement.points.map((point) => <li key={point}>{point}</li>)}</ul>
            </details>
            <label className="ob-check ob-agreement-check">
              <input id={id} type="checkbox" checked={checked} onChange={(event) => toggle(agreement.key, event.target.checked)}
                aria-describedby={`${id}-title`} />
              I have read and accept the {agreement.title.toLowerCase()}
            </label>
          </section>
        );
      })}
      {error && <p className="sc-error" role="alert">{error}</p>}
    </div>
  );
}

/** Step 7: everything entered, with a way back to each section. */
export function ReviewStep({ values, application, agreements, categoryName, onEdit }: {
  values: WizardValues; application: SellerApplication; agreements: SellerAgreement[] | null;
  categoryName: (slug: string) => string; onEdit: (step: number) => void;
}) {
  const editable = application.editableSections;
  const row = (label: string, value: ReactNode) => (
    <div className="sc-review-row"><dt>{label}</dt><dd>{value || <span className="sc-muted">Not added</span>}</dd></div>
  );
  const block = (section: Section, rows: ReactNode) => {
    const problem = application.sections[section].problem;
    return (
      <section key={section} className={`sc-review${problem ? " ob-review-problem" : ""}`} aria-labelledby={`ob-review-${section}`}>
        <div className="sc-review-head">
          <h3 id={`ob-review-${section}`}>
            {problem ? <AlertCircleIcon aria-hidden="true" className="ob-review-icon is-problem" /> : <CheckCircle2Icon aria-hidden="true" className="ob-review-icon" />}
            {sectionLabels[section]}
          </h3>
          {editable.includes(section) && (
            <button type="button" className="sc-link-button" onClick={() => onEdit(stepOf(section))} aria-label={`Edit ${sectionLabels[section].toLowerCase()}`}>
              <PencilIcon aria-hidden="true" /> Edit
            </button>
          )}
        </div>
        {problem && <p className="sc-error" role="alert">{problem}</p>}
        <dl>{rows}</dl>
      </section>
    );
  };
  const { account, business, location, categories, verification } = values;
  const docs = application.verification.documents;
  const recorded = new Map(application.agreements.records.map((item) => [item.key, item]));

  const rows: Record<Section, ReactNode> = {
    account: <>
      {row("Full name", account.fullName)}
      {row("Email", <>{application.account.email}{application.account.emailVerificationRequired && (application.account.emailVerified ? " (confirmed)" : " (not confirmed)")}</>)}
      {row("Phone", account.phone)}
    </>,
    business: <>
      {row("Business name", business.name)}
      {row("Shop address", business.slug && <span className="sc-mono">/vendors/{business.slug}</span>)}
      {row("Business type", business.type && labelOf(businessTypes, business.type))}
      {needsMemberCount(business.type) && row(business.type === "partnership" ? "Partners" : "Members", business.memberCount)}
      {row("Registration", business.registrationStatus && labelOf(registrationStatuses, business.registrationStatus))}
      {business.registrationStatus !== "not_registered" && row("Registration number", business.registrationNumber)}
      {row("TIN", business.tin && maskIdentifier(business.tin))}
      {row("About", business.description)}
      {row("Logo", application.business.logo && <img className="sc-review-logo" src={application.business.logo} alt="Your logo" />)}
      {row("Cover image", application.business.cover ? <img className="ob-review-cover" src={application.business.cover} alt="Your cover image" /> : "GreenFarm's default banner")}
    </>,
    location: <>
      {row("Address", [location.address, location.city, location.region, "Ghana"].filter(Boolean).join(", "))}
      {row("Digital address", location.digitalAddress)}
      {row("Operates from", location.operationType && labelOf(operationTypes, location.operationType))}
      {row("Pickup directions", location.pickupNotes)}
      {row("Business phone", location.businessPhone)}
      {row("WhatsApp", location.whatsapp)}
      {row("Business email", location.businessEmail)}
      {row("Another phone", location.alternativePhone)}
    </>,
    categories: <>
      {row("Main category", categories.primary && categoryName(categories.primary))}
      {row("Other categories", categories.additional.map(categoryName).join(", "))}
    </>,
    verification: <>
      {row("Owner's legal name", verification.legalName)}
      {row("ID", verification.idType && `${labelOf(idTypes, verification.idType)} ${maskIdentifier(verification.idNumber)}`)}
      {row("Documents", docs.length > 0 && (
        <ul className="ob-review-list">
          {docs.map((item) => <li key={item.kind}>{documentLabels[item.kind]}: {item.name || item.format.toUpperCase()} ({fileSize(item.bytes)})</li>)}
        </ul>
      ))}
    </>,
    agreements: <>
      {row("Accepted", agreements && (
        <ul className="ob-review-list">
          {agreements.filter((item) => values.agreements.includes(item.key)).map((item) => (
            <li key={item.key}>{item.title} (version {item.version}{recorded.get(item.key) ? `, ${new Date(recorded.get(item.key)!.acceptedAt).toLocaleDateString()}` : ""})</li>
          ))}
        </ul>
      ))}
    </>,
  };
  return <div className="sc-fields">{sections.map((section) => block(section, rows[section]))}</div>;
}
