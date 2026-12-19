/**
 * PasswordInput: a labelled password field for the delivery partner pages, with an eye button that shows what was typed
 * until it is pressed again. Module: components/Delivery; used by the sign-in, activation and profile forms.
 * Props: id, label, className, and any other <input> attribute.
 */
import { useState, type InputHTMLAttributes } from "react";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { inputClass } from "./ApplicationForm";

type Props = { id: string; label: string; className?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "type" | "className">;

// A labelled password field for the delivery partner pages, with an eye button that shows what was typed until it
// is pressed again. The right padding leaves room for the button (pl-4 pr-12 instead of the shared px-4).
export default function PasswordInput({ id, label, className = "", ...input }: Props) {
  const [shown, setShown] = useState(false);
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-ui-label font-medium text-app-green">{label}</label>
      <div className="relative mt-1.5">
        <input id={id} type={shown ? "text" : "password"} className={inputClass.replace("px-4", "pl-4 pr-12")} {...input} />
        <button type="button" onClick={() => setShown((value) => !value)} aria-label={`${shown ? "Hide" : "Show"} ${label.toLowerCase()}`} aria-pressed={shown}
          aria-controls={id} className="absolute right-1 top-1/2 -translate-y-1/2 grid size-10 place-items-center rounded-lg text-app-text-light hover:text-app-green focus-visible:outline-2 focus-visible:outline-app-green disabled:opacity-50">
          {shown ? <EyeOffIcon className="size-5" aria-hidden="true" /> : <EyeIcon className="size-5" aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}
