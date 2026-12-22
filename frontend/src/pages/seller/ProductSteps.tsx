/**
 * ProductSteps: the numbered bar above the seller's product form. StepLayout: a step with its directions, beside it on a
 * wide page and above it on a narrow one. ProductSummary: the last step, what will be saved.
 * Module: pages/seller. Parents: SellerProductForm.tsx, which keeps the form and the current step (lib/productSteps.ts), and
 * pages/admin/AdminProductForm.tsx, which reuses the same steps so the admin's Add product page looks the same.
 *
 * ProductSteps props: current, problems (the steps with something missing), saved (an existing product opens at any
 * step), onGo(step). StepLayout props: guide (lib/productSteps.ts stepGuide), children. ProductSummary props: what was typed, already as shoppers will read it, and onGo.
 * No state and no requests: the server checks everything again when it is saved.
 */
import type { ReactNode } from "react";
import { CheckIcon, PencilIcon } from "lucide-react";
import Badge from "../../components/admin/Badge";
import Thumb from "../../components/admin/Thumb";
import ui from "../../components/admin/ui.module.css";
import type { Availability } from "../../types";
import { money } from "../admin/lib/format";
import { canReach, PRODUCT_STEPS, stepNames, type ProductStep } from "./lib/productSteps";
import styles from "./ProductSteps.module.css";

interface StepsProps { current: ProductStep; problems: ReadonlySet<ProductStep>; saved: boolean; onGo: (step: ProductStep) => void }

export default function ProductSteps({ current, problems, saved, onGo }: StepsProps) {
  const position = PRODUCT_STEPS.indexOf(current);
  return (
    <nav aria-label="Steps">
      <ol className={styles.steps}>
        {PRODUCT_STEPS.map((step, index) => {
          const done = !problems.has(step) && (saved || index < position);
          return (
            <li key={step}>
              <button type="button" className={styles.step} aria-current={step === current ? "step" : undefined} data-done={done || undefined}
                disabled={!canReach(step, problems, saved)} onClick={() => onGo(step)}>
                <span className={styles.dot} aria-hidden="true">{done && step !== current ? <CheckIcon /> : index + 1}</span>
                {stepNames[step]}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export const StepLayout = ({ guide, children }: { guide: readonly string[]; children: ReactNode }) => (
  <div className={styles.layout}>
    <aside className={styles.guide} aria-label="What to do">
      <h2>What to do</h2>
      <ol>{guide.map((line) => <li key={line}>{line}</li>)}</ol>
    </aside>
    <div className={styles.main}>{children}</div>
  </div>
);

export interface SummaryOption { key: string; label: string; price: number; stock: number; availability: Availability; isActive: boolean }
interface SummaryProps {
  name: string; kind: string; image: string; description: string; storage: string; isOrganic: boolean;
  options: SummaryOption[]; onGo: (step: ProductStep) => void;
}

const supply = ({ availability, isActive, stock }: SummaryOption) =>
  !isActive ? "Not on sale" : availability === "pre-order" ? "On pre-order" : availability === "unavailable" ? "Not available" : `${stock} in stock`;

export function ProductSummary({ name, kind, image, description, storage, isOrganic, options, onGo }: SummaryProps) {
  const change = (step: ProductStep, what: string) => (
    <button type="button" className={`${ui.button} ${ui.secondary} ${ui.small}`} onClick={() => onGo(step)} aria-label={`Change ${what}`}><PencilIcon aria-hidden="true" /> Change</button>
  );
  const part = (title: string, step: ProductStep, what: string, content: ReactNode) => (
    <section className={styles.part}>
      <div className={styles.partHead}><h3>{title}</h3>{change(step, what)}</div>
      {content}
    </section>
  );
  return (
    <div className={styles.summary}>
      {part("Product", "product", "the product", (
        <div className={ui.cellStack}>
          <span className={styles.name}>{name || "No name yet"}</span>
          {kind && <span className={ui.hint}>{kind}</span>}
        </div>
      ))}
      {part("Photo and description", "photo", "the photo and description", (
        <div className={styles.about}>
          <Thumb src={image} alt={name} size={140} />
          <div>
            <p className={styles.text}>{description || "No description. That's fine: it is optional."}</p>
            {storage && <p className={styles.text}><strong>Storage:</strong> {storage}</p>}
            {isOrganic && <Badge tone="success" dot={false}>Certified organic</Badge>}
          </div>
        </div>
      ))}
      {part("Sizes and prices", "prices", "the sizes and prices", (
        <ul className={styles.options}>
          {options.map((option) => (
            <li key={option.key}>
              <span className={styles.name}>{option.label || "No size yet"}</span>
              <span className={ui.hint}>{supply(option)}</span>
              <strong className={ui.num}>{money(option.price)}</strong>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}
