/**
 * DeliveryProfile (/delivery-partner/profile): the rider's own account. Module: pages/delivery.
 *
 * On the left who they are, how much they delivered, and what GreenFarm checked (name, email, vehicle, papers), which
 * only the office can change. On the right what they change themselves, group by group (profile/DetailsCard), then the
 * password, signing out everywhere, and this phone's notifications.
 * API: usePartner (deliveryApi.updateProfile) and deliveryApi.historyTotals for the two counts; without them the page
 * still works and shows a dash.
 */
import { lazy, Suspense } from "react";
import { Clock3, HeartPulse, Lock, MapPin, Phone, ShieldCheck, UserRound } from "lucide-react";
import { deliveryApi } from "../../frontApisRoute/delivery";
import { useResource } from "../../hooks/useResource";
import { ID_LABEL, TRANSPORT_LABEL } from "../../utils/delivery";
import { detailsOf, lastDigits } from "../../utils/riderProfile";
import { usePartner } from "./DeliveryLayout";
import { PageTop } from "./PageTop";
import ChangePassword from "./profile/ChangePassword";
import DetailsCard from "./profile/DetailsCard";
import SignOutEverywhere from "./profile/SignOutEverywhere";
import styles from "./DeliveryProfile.module.css";

// New deliveries on the rider's phone, even with the app closed: only downloaded with this page.
const PushSettings = lazy(() => import("../../components/notifications/PushSettings"));

const monthOf = (date: string) => new Date(date).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

const CARDS = [
  { title: "Contact", icon: Phone, text: "Customers, sellers and the office call this number.", fields: ["phone"] },
  { title: "Where you live", icon: MapPin, text: "Only the office sees your address.", fields: ["region", "city", "address", "digitalAddress"] },
  { title: "Working times", icon: Clock3, text: "Tells the office when you usually work.", fields: ["availability"] },
  { title: "Emergency contact", icon: HeartPulse, text: "Who we call if something happens to you on the road.", fields: ["emergencyContactName", "emergencyContactPhone"] },
] as const;

export default function DeliveryProfile() {
  const { partner, updateProfile } = usePartner();
  const totals = useResource(`rider-all-time:${partner._id}`, () => deliveryApi.historyTotals({}), partner._id).data?.totals;
  const saved = detailsOf(partner);
  const vehicle = [TRANSPORT_LABEL[partner.transportType], partner.vehicleType].filter(Boolean).join(", ");
  const papers = [
    ["Email", partner.email], ["Vehicle", vehicle], ["Registration", partner.vehicleRegistration],
    ["Driver's licence", lastDigits(partner.licenseNumber)], [ID_LABEL[partner.idType], lastDigits(partner.idNumber)],
  ].filter(([, value]) => value);

  return (
    <div className={styles.page}>
      <PageTop icon={UserRound} title="Profile" text="Your details, your password and the notifications on this phone." />
      <div className={styles.columns}>
        <section className={styles.who} aria-labelledby="rider-name">
          <div className={styles.name}>
            <span aria-hidden="true">{partner.fullName.charAt(0).toUpperCase()}</span>
            <div><h2 id="rider-name">{partner.fullName}</h2><p><ShieldCheck aria-hidden="true" />Approved delivery partner</p></div>
          </div>
          <dl className={styles.counts}>
            <div><dt>Orders delivered</dt><dd>{totals?.delivered ?? "–"}</dd></div>
            <div><dt>Days worked</dt><dd>{totals?.days.length ?? "–"}</dd></div>
            <div><dt>Partner since</dt><dd>{partner.approvedAt ? monthOf(partner.approvedAt) : "–"}</dd></div>
          </dl>
          <dl className={styles.papers}>{papers.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          <p className={styles.locked}><Lock aria-hidden="true" />GreenFarm checked these. To change your name, email, vehicle or papers, contact the office.</p>
        </section>

        <div className={styles.main}>
          {CARDS.map((card) => <DetailsCard key={card.title} {...card} saved={saved} onSave={updateProfile} />)}
          <section className={styles.card} aria-labelledby="rider-security">
            <header><Lock aria-hidden="true" /><div><h2 id="rider-security">Sign-in and security</h2><p>You sign in with {partner.email}.</p></div></header>
            <ChangePassword />
            <SignOutEverywhere />
          </section>
          <div className={styles.card}>
            <Suspense fallback={<p role="status">Loading notifications…</p>}><PushSettings account="partner" group="delivery" /></Suspense>
          </div>
        </div>
      </div>
    </div>
  );
}
