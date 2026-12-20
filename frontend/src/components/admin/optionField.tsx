/**
 * Labelled fields of a selling option, with their hint or error under them. Module: components/admin.
 * Used by SellingOptionsEditor.tsx, PackageFields.tsx and the example options in pages/admin/AdminProductTypes.tsx.
 */
import type { ReactNode } from "react";
import type { OptionErrors } from "../../utils/optionForm";
import ui from "./ui.module.css";
import styles from "./SellingOptionsEditor.module.css";

export type Control = { id: string; "aria-invalid": true | undefined; "aria-describedby": string | undefined };
export type Field = (key: keyof OptionErrors, title: ReactNode, control: (props: Control) => ReactNode, hint?: ReactNode) => ReactNode;
export const optional = <span className={ui.optional}>(optional)</span>;

/** Makes the fields of one option. `id` is unique to it; `errors` are its problems by field. */
export const fieldsFor = (id: string, errors: OptionErrors): Field => (key, title, control, hint) => {
  const note = errors[key] ?? hint;
  return (
    <div className={ui.field}>
      <label className={ui.label} htmlFor={`${id}-${key}`}>{title}</label>
      {control({ id: `${id}-${key}`, "aria-invalid": errors[key] ? true : undefined, "aria-describedby": note ? `${id}-${key}-note` : undefined })}
      {note && <span id={`${id}-${key}-note`} className={errors[key] ? styles.error : ui.hint} role={errors[key] ? "alert" : undefined}>{note}</span>}
    </div>
  );
};
