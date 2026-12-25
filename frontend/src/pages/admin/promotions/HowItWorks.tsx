/**
 * HowItWorks: the four steps of a campaign, and HowDialog: the questions people ask about promotions. Module:
 * pages/admin/promotions. The words follow what the server really does (backend/services/promotions.ts and
 * promotionCounts.ts). No state, no requests.
 */
import { ArrowRightIcon, ChartNoAxesColumnIcon, ClipboardListIcon, ImageIcon, TagIcon } from "lucide-react";
import Modal from "../../../components/admin/Modal";
import ui from "../../../components/admin/ui.module.css";
import styles from "./promotions.module.css";

const STEPS = [
  { icon: ClipboardListIcon, title: "Campaign details", text: "Add a campaign name, internal note, and placement (home page, deals page)." },
  { icon: TagIcon, title: "Select discounted products", text: "Choose from products with seller-set discounts across participating sellers." },
  { icon: ImageIcon, title: "Set banner and schedule", text: "Upload a banner, add a headline, and set the start and end date." },
  { icon: ChartNoAxesColumnIcon, title: "Publish and track", text: "Go live with one click and follow views, clicks and product interest." },
];

export default function HowItWorks() {
  return (
    <section className={styles.how} aria-labelledby="how-promotions-work">
      <h3 id="how-promotions-work">How it works</h3>
      <ol>
        {STEPS.map(({ icon: Icon, title, text }, index) => (
          <li key={title}>
            <span className={styles.tile} aria-hidden="true"><Icon /></span>
            {index < STEPS.length - 1 && <ArrowRightIcon className={styles.howArrow} aria-hidden="true" />}
            <b>{index + 1}. {title}</b>
            <p>{text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const ANSWERS = [
  { question: "Who pays for the discount?", answer: "The seller, who already set it on their own product. GreenFarm does the same for its own products. A campaign only gathers those products: it never changes a price." },
  { question: "Which products can join?", answer: "Products that are in the store, in stock, and have a discount of their own. If the discount ends or the product sells out, it leaves the campaign by itself." },
  { question: "What do shoppers see?", answer: "Your banner on the home page, the deals page, or both, from the start date to the end date. It opens a page with all the products of the campaign." },
  { question: "Are sellers told?", answer: "Yes. When you publish, each independent seller with a product in the campaign gets one notice, naming the campaign and its dates." },
  { question: "What is counted?", answer: "A view is a banner that was at least half on the screen for one second. A click is a banner that was opened. Product interest is a product opened from the campaign's page. Known robots are left out and nothing about the shopper is kept." },
  { question: "Can I change it later?", answer: "Yes, until it ends, except its web address. You can also end it early. A campaign that was published stays on record; only a draft can be deleted." },
];

export function HowDialog({ open, onClose, onCreate }: { open: boolean; onClose: () => void; onCreate: () => void }) {
  return (
    <Modal open={open} onClose={onClose} wide title="How promotions work" description="What a campaign does for shoppers, sellers and GreenFarm."
      footer={<>
        <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={onClose}>Close</button>
        <button type="button" className={`${ui.button} ${ui.primary}`} onClick={onCreate}>Create campaign</button>
      </>}>
      <dl className={styles.answers}>
        {ANSWERS.map(({ question, answer }) => <div key={question}><dt>{question}</dt><dd>{answer}</dd></div>)}
      </dl>
    </Modal>
  );
}
