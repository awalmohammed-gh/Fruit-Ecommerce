/**
 * Labelled fields of a selling option, with their hint or error under them. Module: components/admin.
 * Used by SellingOptionsEditor.tsx, PackageFields.tsx and the example options in pages/admin/AdminProductTypes.tsx.
 */
import type { ReactNode } from "react";
import type { OptionErrors } from "../../utils/optionForm";
import ui from "./ui.module.css";
import styles from "./SellingOptionsEditor.module.css";

export type Control = { id: string; "aria-invalid"?: boolean | undefined; "aria-describedby"?: string | undefined };
export type Field = (key: keyof OptionErrors, title: ReactNode, control: (props: Control) => ReactNode, hint?: ReactNode, choices?: boolean) => ReactNode;
export const optional = <span className={ui.optional}>(optional)</span>;

/**
 * Makes the fields of one option. `id` is unique to it; `errors` are its problems by field. With `choices` the control is
 * a set of buttons (Choices.tsx), named by the title's id, and the hint is read before them instead of after.
 */
export const fieldsFor = (id: string, errors: OptionErrors): Field => (key, title, control, hint, choices = false) => {
  const own = `${id}-${key}`, text = errors[key] ?? hint;
  const note = text && <span id={`${own}-note`} className={errors[key] ? styles.error : ui.hint} role={errors[key] ? "alert" : undefined}>{text}</span>;
  return (
    <div className={ui.field}>
      {choices ? <span id={`${own}-label`} className={ui.label}>{title}</span> : <label className={ui.label} htmlFor={own}>{title}</label>}
      {choices && note}
      {control({ id: own, "aria-invalid": errors[key] ? true : undefined, "aria-describedby": note ? `${own}-note` : undefined })}
      {!choices && note}
    </div>
  );
};
