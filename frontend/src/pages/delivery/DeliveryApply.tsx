/**
 * DeliveryApply (/delivery-partner/apply): the public page to apply as a delivery partner (feature: delivery partner
 * portal), no customer account needed. Module: pages/delivery.
 * Since 2026-12-22 it opens in its own layout outside the customer store (layout/DeliveryOnboardingLayout.tsx) and
 * shows only what the applicant fills in: a heading, what to have ready, and ApplicationForm. The store's sales
 * banner, perks and steps were removed from this page; the home page's delivery partner box does that job.
 * After submitting it shows the ApplicationStatusCard with the reference code.
 * The email and reference are kept in memory only for this visit (utils/partnerApplication.ts); a refresh forgets
 * them, and the status can be checked again by entering them. API: deliveryApi.status.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { deliveryApi, type PartnerApplication } from "../../frontApisRoute/delivery";
import { useResource } from "../../hooks/useResource";
import ApplicationForm from "../../components/Delivery/ApplicationForm";
import ApplicationStatusCard from "../../components/Delivery/ApplicationStatusCard";
import { forgetApplication, saveApplication, savedApplication } from "../../utils/partnerApplication";
import styles from "./DeliveryApply.module.css";

// Public: anyone can apply here without a GreenFarm customer account.
export default function DeliveryApply() {
  useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }); }, []);

  // An application submitted during this page visit, retained across client-side navigation.
  const [saved, setSaved] = useState(savedApplication);
  // A refresh forgets the email and reference; status can still be checked by entering them again.
  const known = saved?.reference ? saved : null;
  const [submitted, setSubmitted] = useState<{ application: PartnerApplication; reference: string } | null>(null);
  const [reapplying, setReapplying] = useState(false);
  const lookup = useResource(`partner-status:${known?.email ?? ""}:${known?.reference ?? ""}`, () => (known && !submitted ? deliveryApi.status(known.email, known.reference) : Promise.resolve(null)));
  const current = submitted?.application ?? lookup.data?.application ?? null;
  const reference = submitted?.reference ?? saved?.reference ?? "";

  const startOver = () => { forgetApplication(); setSaved(null); setSubmitted(null); setReapplying(false); };
  const showForm = reapplying || (!current && !(known && !lookup.error && !lookup.data));

  let body;
  if (showForm) {
    body = (
      <>
        <div className={styles.head}>
          <h1 className={styles.title}>Delivery partner application</h1>
          <p>Takes about five minutes. Fields marked optional can be left blank. No GreenFarm shopping account needed.</p>
        </div>
        <div className={styles.ready}>
          <p className={styles.readyTitle}>Have these ready</p>
          <ul>
            <li>Your contact and address details</li>
            <li>A valid ID and an emergency contact</li>
            <li>Vehicle and licence details, if you drive</li>
          </ul>
          <p>After you submit, save your reference code: you need it to check your status and activate your account.
            Already applied? <Link to="/delivery-partner/status">Check your status</Link></p>
        </div>
        {saved && !known && !reapplying && (
          <p className="mb-4 rounded-xl bg-app-cream border border-app-border p-3 text-ui-body text-zinc-700">
            You applied before as <strong>{saved.email}</strong>. <Link to="/delivery-partner/status" className="font-semibold text-app-green hover:underline">Check your status</Link> with your reference code.
          </p>
        )}
        {known && lookup.error && !reapplying && (
          <p role="alert" className="mb-4 rounded-xl bg-amber-50 border border-amber-100 p-3 text-ui-body text-amber-900">We couldn't load the application saved on this device ({lookup.error}). You can check it from the status page, or apply below.</p>
        )}
        <ApplicationForm
          previous={reapplying ? current : null}
          onSubmitted={(application, code) => {
            saveApplication({ email: application.email, reference: code });
            setSaved({ email: application.email, reference: code });
            setSubmitted({ application, reference: code });
            setReapplying(false);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      </>
    );
  } else if (!current) {
    body = <div role="status" className="bg-white rounded-2xl border border-app-border/60 p-10 text-center text-ui-body text-app-text-light">Loading your application…</div>;
  } else {
    body = (
      <div className="space-y-3">
        <h1 className="sr-only">Your delivery partner application</h1>
        <ApplicationStatusCard application={current} reference={reference} justSubmitted={submitted !== null} onApplyAgain={() => setReapplying(true)} />
        <p className="text-center text-ui-caption text-app-text-light">
          Not your application? <button type="button" onClick={startOver} className="font-semibold text-app-green hover:underline">Start a new one</button>
        </p>
      </div>
    );
  }

  return <div className={styles.page}>{body}</div>;
}
