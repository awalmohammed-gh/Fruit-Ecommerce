/**
 * Stepper: the four steps of the campaign form, in any order. Module: pages/admin/promotions. A finished step has a tick; one
 * that still needs something, once saving was tried, says so. Props: step, problems (by field), tried and onStep.
 */
import { CheckIcon, ChartNoAxesColumnIcon, ClipboardListIcon, ImageIcon, TagIcon } from "lucide-react";
import { STEPS, type Problem, type StepNumber } from "../lib/promotionPage";
import styles from "./editor.module.css";

const ICONS = { 1: ClipboardListIcon, 2: TagIcon, 3: ImageIcon, 4: ChartNoAxesColumnIcon };

interface StepperProps { step: StepNumber; problems: Partial<Record<Problem, string>>; tried: boolean; published: boolean; onStep: (step: StepNumber) => void }

export default function Stepper({ step, problems, tried, published, onStep }: StepperProps) {
  return (
    <nav className={styles.stepper} aria-label="Steps of the campaign">
      <ol>
        {STEPS.map(({ number, title, text, problems: keys }) => {
          const Icon = ICONS[number], problem = tried && keys.some((key) => problems[key]);
          const done = number === 4 ? published : !keys.some((key) => problems[key]);
          return (
            <li key={number}>
              <button type="button" aria-current={number === step ? "step" : undefined} data-problem={problem || undefined} onClick={() => onStep(number)}>
                <span className={styles.stepIcon} aria-hidden="true"><Icon />{done && <i><CheckIcon /></i>}</span>
                <span><b>{number}. {title}</b><small>{problem ? "Needs your attention" : text}</small></span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
