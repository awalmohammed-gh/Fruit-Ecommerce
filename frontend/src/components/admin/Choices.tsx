/**
 * Choices: one question of a form with all its answers in view, as buttons to tap. Nothing has to be opened first.
 * Module: components/admin. Used by ProductTypePicker, PackageFields, SellingOptionsEditor and the two product forms.
 *
 * Props: control (id and error state; the question's own text has the id `${id}-label`), value, groups (the answers, under
 * a small heading when a group has a title), onChange(value), empty (what it says when nothing is chosen), optional (adds
 * `empty` as an answer, so a choice can be taken back), cards (wider answers with a picture or an explanation), disabled,
 * lists (a drop-down list instead, for the crowded example sizes in pages/admin/AdminProductTypes.tsx).
 * They are radio buttons underneath, so the arrow keys move between them and screen readers say how many there are.
 * No state and no requests.
 */
import { Fragment, useId } from "react";
import { ShoppingBasketIcon } from "lucide-react";
import { sizedImage } from "../../utils/links";
import type { Control } from "./optionField";
import styles from "./Choices.module.css";
import ui from "./ui.module.css";

export interface Choice {
  value: string; label: string;
  /** A line under it that explains it. */
  hint?: string;
  /** A picture's address, or "" for a basket in its place. Left out: no picture at all. */
  photo?: string;
}
export interface ChoiceGroup { title?: string; choices: Choice[] }
interface ChoicesProps {
  control: Control; value: string; groups: ChoiceGroup[]; onChange: (value: string) => void;
  empty: string; optional?: boolean; cards?: boolean; disabled?: boolean; lists?: boolean;
}

export default function Choices({ control, value, groups, onChange, empty, optional = false, cards = false, disabled = false, lists = false }: ChoicesProps) {
  const name = useId();
  const filled = groups.filter((group) => group.choices.length > 0);

  if (lists) {
    const options = (choices: Choice[]) => choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>);
    return (
      <select {...control} className={ui.select} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        <option value="">{empty}</option>
        {filled.map((group, index) => (group.title ? <optgroup key={group.title} label={group.title}>{options(group.choices)}</optgroup> : <Fragment key={index}>{options(group.choices)}</Fragment>))}
      </select>
    );
  }

  const answer = (choice: Choice) => (
    // data-checked, data-disabled and data-photo carry the state to the CSS, so the chosen answer is highlighted in
    // browsers without :has() too (Safari before 15.4, Firefox before 121, Chrome before 105).
    <label key={choice.value} className={styles.choice} data-checked={choice.value === value || undefined}
      data-disabled={disabled || undefined} data-photo={choice.photo !== undefined || undefined}>
      <input type="radio" name={name} value={choice.value} checked={choice.value === value} disabled={disabled} onChange={() => onChange(choice.value)} />
      {choice.photo !== undefined && (
        <span className={styles.photo} aria-hidden="true">{choice.photo ? <img src={sizedImage(choice.photo, 96)} alt="" width={40} height={40} loading="lazy" /> : <ShoppingBasketIcon />}</span>
      )}
      <span className={styles.text}>{choice.label}{choice.hint && <span className={ui.hint}>{choice.hint}</span>}</span>
    </label>
  );
  return (
    <div {...control} role="radiogroup" aria-labelledby={`${control.id}-label`} className={`${styles.choices} ${cards ? styles.cards : ""}`}>
      {optional && filled.length > 0 && <div className={styles.row}>{answer({ value: "", label: empty })}</div>}
      {filled.map((group, index) => (
        <div key={group.title ?? index} className={styles.group}>
          {group.title && <span className={styles.title}>{group.title}</span>}
          <div className={styles.row} data-photos={group.choices.some((choice) => choice.photo !== undefined) || undefined}>{group.choices.map(answer)}</div>
        </div>
      ))}
      {!filled.length && <span className={ui.hint}>{empty}</span>}
    </div>
  );
}
