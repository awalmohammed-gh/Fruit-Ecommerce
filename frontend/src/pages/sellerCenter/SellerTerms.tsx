/**
 * GreenFarm seller terms (/sell/terms, inside layout/SellerCenterLayout.tsx). Seller Center Phase B.
 * Module: seller onboarding. Static content, no API calls, state or hooks. Reusable: no.
 * Applicants accept these terms in the Agreements step of the application (pages/sellerCenter/SellerApply.tsx,
 * with the other seller agreements from backend/config/sellerAgreements.ts); the server records the time and
 * SELLER_TERMS_VERSION (backend/config/sellerTerms.ts) with the application.
 * 2026-12-19 (seller onboarding redesign): section 10 says the owner's ID is required and how documents are kept.
 * 2026-12-20: sections 5 to 8 say the same as the agreements "fees", "your-money", "payments" and "cancellations-refunds".
 * 2026-12-23: section 5 says the percentage can depend on the price.
 * When the wording changes, update TERMS_UPDATED here and SELLER_TERMS_VERSION on the server together, so each
 * seller's record shows which version they agreed to.
 * This is starter wording for the GreenFarm team to review; it is not legal advice.
 */
import { Link } from "react-router-dom";

/** Keep equal to SELLER_TERMS_VERSION in backend/config/sellerTerms.ts. */
const TERMS_UPDATED = "2026-12-23";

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
    title: "5. Prices and fees",
    points: [
      "You set your own prices. GreenFarm does not change your prices without your agreement.",
      "It is free to join and to list your products. There is no monthly fee.",
      "GreenFarm keeps a percentage of the price of the goods you sell. It starts on a day we announce. Orders placed before that day have no percentage.",
      "The percentage comes out of your price. It is not added to what the customer pays, and it is never taken from the delivery fee or tax.",
      "It can be different for each category, product or size, and for different prices. The price of one unit decides, not the total of the order. When you set a price, Seller Center shows how much you will receive.",
      "GreenFarm may keep a higher percentage from a certain price. Then a price just above it can leave you a little less than a price just below it. Seller Center tells you when this happens, and you choose your price.",
      "For example, if you sell goods for GH₵100 and the percentage is 10%, GreenFarm keeps GH₵10 and you receive GH₵90.",
      "We will tell you in Seller Center and by email at least 7 days before the percentage starts, and at least 7 days before any increase. You can decide whether to continue selling.",
      "A change never affects orders already placed.",
    ],
  },
  {
    title: "6. Your money is safe with GreenFarm",
    points: [
      "GreenFarm will never run away with your money.",
      "Your share of every sale belongs to you, not to GreenFarm. GreenFarm receives it for you and holds it in trust until we pay you.",
      "We keep sellers’ money separate from GreenFarm’s own money. We do not spend it, lend it or use it to run our business.",
      "We take only what this agreement allows: our percentage, your share of refunds that came from your side, and corrections we explain to you.",
      "If you stop selling, if we close your shop, or if GreenFarm itself closes, we still owe you your money and must pay it.",
      "Ghanaian law protects you. Under sections 128 and 129 of the Criminal Offences Act, 1960 (Act 29), a person who dishonestly takes money they hold in trust for someone else commits a crime called fraudulent breach of trust.",
      "This agreement counts even though you accept it online. Section 23 of the Electronic Transactions Act, 2008 (Act 772) says an agreement made electronically is valid.",
      "If we disagree about money, contact us first. We can then both agree to use a mediator under the Alternative Dispute Resolution Act, 2010 (Act 798). You can always report to the police or go to court.",
    ],
  },
  {
    title: "7. How you are paid",
    points: [
      "Customers pay GreenFarm by cash or mobile money when their order is delivered.",
      "Your money is ready after GreenFarm has received the payment and the waiting days are over. Your Earnings page shows the number of waiting days.",
      "We send it within 7 days after it is ready, to the mobile money or bank account you added. You must give the correct account details.",
      "If a rider loses or does not hand in the cash, you still receive your full share.",
      "Your Earnings page shows every order, GreenFarm’s part, refunds and payments. Each payment has a reference you can check.",
    ],
  },
  {
    title: "8. Cancellations and refunds",
    points: [
      "Shoppers may cancel an order before it is confirmed. You may decline an order you cannot fulfil, with a reason.",
      "Customers pay by cash or mobile money on delivery. If a product is wrong, damaged or spoiled, GreenFarm looks at what happened and decides on the refund. You agree to help.",
      "If the problem came from your side, your share of the refunded goods is taken from your next payment. GreenFarm also gives up its percentage on those goods.",
      "If it did not come from your side, GreenFarm pays for the refund and you keep your money.",
      "Repeated cancellations or quality complaints can lead to suspension.",
    ],
  },
  {
    title: "9. Customer information",
    points: [
      "Seller Center shows you only what you need to fulfil an order. Use it only for that order, never for marketing without the customer's consent, and do not share it.",
    ],
  },
  {
    title: "10. Your information and documents",
    points: [
      "Your shop page shows your business name, description, logo, category and city and region. Your address, phone numbers and documents are not shown to shoppers.",
      "To verify who runs the business, GreenFarm asks for the owner's ID (Ghana Card, passport, driver's licence or voter ID), and a business registration certificate from registered companies, partnerships and cooperatives. Documents are stored privately and used only by GreenFarm's team to verify your business.",
    ],
  },
  {
    title: "11. Suspension and closing",
    points: [
      "GreenFarm may pause or suspend a shop that breaks these terms, puts customers at risk or receives serious complaints, and will tell you the reason. Orders already placed remain visible to you.",
      "You can ask GreenFarm to close your shop at any time.",
    ],
  },
  {
    title: "12. Changes to these terms",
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
