/**
 * GreenFarm seller terms (/sell/terms, inside layout/SellerCenterLayout.tsx). Seller Center Phase B.
 * Module: seller onboarding. Static content, no API calls, state or hooks. Reusable: no.
 * Applicants accept these terms in the Agreements step of the application (pages/sellerCenter/SellerApply.tsx,
 * with the other seller agreements from backend/config/sellerAgreements.ts); the server records the time and
 * SELLER_TERMS_VERSION (backend/config/sellerTerms.ts) with the application.
 * 2026-12-19 (seller onboarding redesign): section 7 says the owner's ID is required and how documents are kept.
 * When the wording changes, update TERMS_UPDATED here and SELLER_TERMS_VERSION on the server together, so each
 * seller's record shows which version they agreed to.
 * This is starter wording for the GreenFarm team to review; it is not legal advice.
 */
import { Link } from "react-router-dom";

/** Keep equal to SELLER_TERMS_VERSION in backend/config/sellerTerms.ts. */
const TERMS_UPDATED = "2026-12-19";

const sections: { title: string; points: string[] }[] = [
  {
    title: "1. Who can sell",
    points: [
      "You run a real business, farm or trade in Ghana and are at least 18 years old.",
      "You apply with your own GreenFarm account. The account owner is responsible for the business and for anyone they invite to help run it.",
      "The details you give GreenFarm (business name, contact numbers, location and any documents) are true and kept up to date.",
    ],
  },
  {
    title: "2. Review and approval",
    points: [
      "GreenFarm reviews every application and may ask for more information. We may approve or decline an application, and we will tell you the reason if we decline it.",
      "Your shop appears on GreenFarm only after approval. GreenFarm may also review listings before they go live.",
    ],
  },
  {
    title: "3. Your products and listings",
    points: [
      "List only products you have the right to sell and that are legal to sell in Ghana. Food must be safe, stored properly and within its use-by date.",
      "Describe products honestly: name, photos, weight or unit, price in Ghana cedis and any discount must match what the customer receives.",
      "Keep stock levels up to date, and pause or remove listings you can no longer supply.",
      "GreenFarm may hide or remove a listing that breaks these terms or the law, and will tell you why.",
    ],
  },
  {
    title: "4. Orders and pickup",
    points: [
      "Accept, prepare and pack orders promptly, and have them ready when a GreenFarm rider arrives at your pickup address.",
      "If you cannot fulfil an order, update it in Seller Center straight away so the customer can be told.",
      "Riders deliver on GreenFarm's behalf. Treat them and customers with respect.",
    ],
  },
  {
    title: "5. Prices, fees and payments",
    points: [
      "You set your own prices. GreenFarm does not change your prices without your agreement.",
      "GreenFarm charges no seller fees or commissions at this time. Before introducing any, GreenFarm will tell you in Seller Center and by email, with time to decide whether to continue selling.",
    ],
  },
  {
    title: "6. Customer information",
    points: [
      "Seller Center shows you only what you need to fulfil an order. Use it only for that order, never for marketing without the customer's consent, and do not share it.",
    ],
  },
  {
    title: "7. Your information and documents",
    points: [
      "Your shop page shows your business name, description, logo, category and city and region. Your address, phone numbers and documents are not shown to shoppers.",
      "To verify who runs the business, GreenFarm asks for the owner's ID (Ghana Card, passport, driver's licence or voter ID), and a business registration certificate from registered companies, partnerships and cooperatives. Documents are stored privately and used only by GreenFarm's team to verify your business.",
    ],
  },
  {
    title: "8. Suspension and closing",
    points: [
      "GreenFarm may pause or suspend a shop that breaks these terms, puts customers at risk or receives serious complaints, and will tell you the reason. Orders already placed remain visible to you.",
      "You can ask GreenFarm to close your shop at any time.",
    ],
  },
  {
    title: "9. Changes to these terms",
    points: [
      "GreenFarm may update these terms. We will tell sellers about important changes before they apply. The date below shows the current version.",
    ],
  },
];

export default function SellerTerms() {
  return (
    <article className="sc-page sc-terms-page" aria-labelledby="sc-terms-title">
      <p className="sc-kicker">Seller Center</p>
      <h1 id="sc-terms-title">GreenFarm seller terms</h1>
      <p className="sc-auth-text">
        These terms apply to every business that sells on GreenFarm. Please read them before you apply. Last updated{" "}
        <time dateTime={TERMS_UPDATED}>{new Date(`${TERMS_UPDATED}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}</time>.
      </p>
      {sections.map((section) => (
        <section key={section.title} className="sc-terms-section">
          <h2>{section.title}</h2>
          <ul>{section.points.map((point) => <li key={point}>{point}</li>)}</ul>
        </section>
      ))}
      <div className="sc-actions">
        <Link className="sc-button sc-button-primary" to="/sell/apply">Apply to sell</Link>
        <Link className="sc-button sc-button-ghost" to="/sell">Back to Seller Center</Link>
      </div>
    </article>
  );
}
