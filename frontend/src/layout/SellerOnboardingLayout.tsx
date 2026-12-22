/**
 * The seller onboarding environment (seller onboarding redesign). Module: seller onboarding.
 * Route (App.tsx): /sell/apply, the guided application in pages/sellerCenter/SellerApply.tsx.
 *
 * A focused shell with no marketplace navbar, search, cart, categories or footer, so the applicant isn't pulled
 * away halfway through. The header has the GreenFarm logo (back to the Seller Center welcome page), the words
 * "Seller registration", a Help button that opens a small panel with GreenFarm's seller support contacts, and
 * "Exit" back to Seller Center (each step is saved on the server, so leaving loses only what wasn't saved yet; the
 * page's own "Save and exit" saves first). The step progress and the Previous / Save and exit / Continue controls
 * belong to the page, which knows the application.
 * Hooks: useSellerSupport (the store's phone and email from admin settings, as in the store footer), and local state
 * for the help panel (closed by Escape, by clicking outside, or by the button).
 * Child pages render in <Outlet /> inside a Suspense boundary. Styles: seller-center.css (shared sc- classes and the
 * colour variables on .sc-shell) and onboarding.css (ob- classes, this environment only).
 * Reusable: no. Security: display only; every step is checked and stored by the server against the session.
 */
import { Suspense, useEffect, useId, useRef, useState } from "react";
import { Link, Outlet } from "react-router-dom";
import { CircleHelpIcon, MailIcon, PhoneIcon, XIcon } from "lucide-react";
import StoreIcon from "../components/brand/StoreIcon";
import Loading from "../components/card/Loading";
import { useSellerSupport } from "../hooks/useSellerSupport";
import "../pages/sellerCenter/seller-center.css";
import "../pages/sellerCenter/onboarding.css";


export default function SellerOnboardingLayout() {
  const support = useSellerSupport();
  const [helpOpen, setHelpOpen] = useState(false);
  const panelId = useId();
  const helpRef = useRef<HTMLDivElement>(null);

  // The help panel closes with Escape or a click anywhere outside it.
  useEffect(() => {
    if (!helpOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setHelpOpen(false); };
    const onClick = (event: MouseEvent) => { if (!helpRef.current?.contains(event.target as Node)) setHelpOpen(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onClick); };
  }, [helpOpen]);

  return (
    <div className="sc-shell ob-shell">
      <a href="#ob-main" className="sc-skip">Skip to content</a>
      <header className="ob-header">
        <div className="ob-header-inner">
          <Link to="/sell" className="ob-brand" aria-label="GreenFarm Seller Center">
            <StoreIcon size={32} />
            <span className="ob-brand-name">Green<strong>Farm</strong></span>
            <span className="ob-brand-divider" aria-hidden="true" />
            <span className="ob-brand-tag">Seller registration</span>
          </Link>
          <div className="ob-header-actions">
            <div className="ob-help" ref={helpRef}>
              <button type="button" className="ob-header-button" aria-label="Help" aria-expanded={helpOpen} aria-controls={panelId}
                onClick={() => setHelpOpen((open) => !open)}>
                <CircleHelpIcon aria-hidden="true" /> <span>Help</span>
              </button>
              {helpOpen && (
                <div id={panelId} className="ob-help-panel" role="dialog" aria-label="Seller support">
                  <div className="ob-help-head">
                    <p className="ob-help-title">Need help with your application?</p>
                    <button type="button" className="ob-help-close" onClick={() => setHelpOpen(false)} aria-label="Close help">
                      <XIcon aria-hidden="true" />
                    </button>
                  </div>
                  <p className="ob-help-text">GreenFarm's seller team can answer questions about the steps, documents and review.</p>
                  <a className="ob-help-link" href={support.phoneHref}><PhoneIcon aria-hidden="true" /> {support.phone}</a>
                  <a className="ob-help-link" href={`mailto:${support.email}`}><MailIcon aria-hidden="true" /> {support.email}</a>
                  <Link className="ob-help-more" to="/sell/terms" target="_blank" rel="noopener">Read the seller terms</Link>
                </div>
              )}
            </div>
            <Link to="/sell" className="ob-header-button ob-exit">Exit</Link>
          </div>
        </div>
      </header>
      <main id="ob-main" className="ob-main" tabIndex={-1}>
        <Suspense fallback={<Loading label="Loading" />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
