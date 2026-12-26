/**
 * The environment of the pages for brands (2026-12-22). Module: layout.
 * Routes (App.tsx): /promote-your-brand (pages/promoteBrand/BrandLanding.tsx), which shows and explains it,
 * /promote-your-brand/start (PromoteBrand.tsx), where a business asks to advertise, and /promote-your-brand/pay (BrandPay.tsx), where it pays with its private link,
 * and /promote-your-brand/results (BrandResults.tsx), where it sees how its advert is doing, with a link of its own.
 *
 * It isn't for shoppers, so it sits outside the customer store: no store header, search, categories, footer or phone
 * bottom bar. The header has the GreenFarm logo and "Brand advertising" (to /promote-your-brand), on that page links to
 * its parts and a button to the plans (/promote; from 1180px; the page has them too), Help (GreenFarm's phone and
 * email in a small panel, closed by Escape or a click outside) and Exit, back to the store.
 * The form comes straight after the plans page, so there the header and the background are the same dark green.
 * It uses the seller application's header styles (seller-center.css and onboarding.css, the sc- and ob- classes), like
 * layout/DeliveryOnboardingLayout.tsx. Reusable: no. Security: display only.
 */
import { Suspense, useEffect, useId, useRef, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { CircleHelpIcon, MailIcon, PhoneIcon, XIcon } from "lucide-react";
import StoreIcon from "../components/brand/StoreIcon";
import Loading from "../components/card/Loading";
import { useSellerSupport } from "../hooks/useSellerSupport";
import "../pages/sellerCenter/seller-center.css";
import "../pages/sellerCenter/onboarding.css";
import styles from "./BrandRequestLayout.module.css";

const HOME = "/promote-your-brand";
/** The parts of the page for brands (pages/promoteBrand/BrandLanding.tsx), by their ids. */
const PARTS = [["how", "How it goes"], ["questions", "Questions"]] as const;
/** Every plan with its price (pages/promote/Plans.tsx): the step after this page. */
const PLANS = "/promote?for=brand";

export default function BrandRequestLayout() {
  const support = useSellerSupport();
  const path = useLocation().pathname.replace(/\/$/, "");
  const onHome = path === HOME, onForm = path === `${HOME}/start`;
  const [helpOpen, setHelpOpen] = useState(false);
  const panelId = useId();
  const helpRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!helpOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setHelpOpen(false); };
    const onClick = (event: MouseEvent) => { if (!helpRef.current?.contains(event.target as Node)) setHelpOpen(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onClick); };
  }, [helpOpen]);
  return (
    <div className={`sc-shell ob-shell ${onForm ? styles.night : ""}`}>
      <a href="#ob-main" className="sc-skip">Skip to content</a>
      <header className="ob-header">
        <div className="ob-header-inner">
          <Link to={HOME} className="ob-brand" aria-label="GreenFarm brand advertising">
            <StoreIcon size={32} />
            <span className="ob-brand-name">Green<strong>Farm</strong></span>
            <span className="ob-brand-divider" aria-hidden="true" />
            <span className="ob-brand-tag">Brand advertising</span>
          </Link>
          {onHome && <nav className={styles.parts} aria-label="On this page">{PARTS.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}</nav>}
          <div className="ob-header-actions">
            {onHome && <Link to={PLANS} className={styles.start}>See plans and prices</Link>}
            <div className="ob-help" ref={helpRef}>
              <button type="button" className="ob-header-button" aria-label="Help" aria-expanded={helpOpen} aria-controls={panelId} onClick={() => setHelpOpen((open) => !open)}>
                <CircleHelpIcon aria-hidden="true" /> <span>Help</span>
              </button>
              {helpOpen && (
                <div id={panelId} className="ob-help-panel" role="dialog" aria-label="Help">
                  <div className="ob-help-head">
                    <p className="ob-help-title">Do you have a question?</p>
                    <button type="button" className="ob-help-close" onClick={() => setHelpOpen(false)} aria-label="Close help"><XIcon aria-hidden="true" /></button>
                  </div>
                  <p className="ob-help-text">Call or write to us about advertising on GreenFarm.</p>
                  <a className="ob-help-link" href={support.phoneHref}><PhoneIcon aria-hidden="true" /> {support.phone}</a>
                  <a className="ob-help-link" href={`mailto:${support.email}`}><MailIcon aria-hidden="true" /> {support.email}</a>
                </div>
              )}
            </div>
            <Link to="/" className="ob-header-button ob-exit">Exit</Link>
          </div>
        </div>
      </header>
      <main id="ob-main" className="ob-main" tabIndex={-1}>
        <Suspense fallback={<Loading label="Loading" />}><Outlet /></Suspense>
      </main>
    </div>
  );
}
