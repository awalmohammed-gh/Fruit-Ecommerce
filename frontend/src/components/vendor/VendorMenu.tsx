/**
 * VendorMenu: one dropdown of the vendor directory's toolbar (category, location, sort). Module: components/vendor;
 * styles in pages/vendors.css. Parent: pages/VendorDirectory.
 *
 * The button shows what the menu is for and the current choice. On wide screens the choices open in a panel under
 * it; on phones they slide up as a sheet with a title and a close button, with rows big enough to tap.
 * Both are the same native <dialog>: as a modal (phones) the browser traps focus, blocks the page behind and closes
 * on Escape or Android's Back; as a plain panel it closes on Escape, Tab or a press outside (useClickOutside).
 * Either way, closing gives focus back to the button.
 *
 * Keyboard: arrows, Home and End move through the choices, typing a letter jumps to the next one starting with it,
 * Enter or Space picks.
 * Props: label (what the menu chooses), icon, value, options (value, label, and a photo when they have pictures;
 * "" marks a choice without one), onChange(value). The first option is the default: any other is shown as active.
 */
import { Check, ChevronDown, ShoppingBasket, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useClickOutside } from "../../hooks/useClickOutside";
import { sizedImage } from "../../utils/links";

export interface VendorMenuOption { value: string; label: string; photo?: string }

/** Where the menu is a sheet; the same width as the phone block in pages/vendors.css. */
const PHONE = "(max-width: 767px)";

export default function VendorMenu({ label, icon, value, options, onChange }: {
  label: string;
  icon: ReactNode;
  value: string;
  options: VendorMenuOption[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(wrapper, close, open);
  const selected = options.find(option => option.value === value) ?? options[0];

  useEffect(() => {
    const dialog = panel.current;
    const opener = button.current;
    if (!open || !dialog) return;
    const phone = window.matchMedia(PHONE);
    const page = document.documentElement;
    const previousOverflow = page.style.overflow;
    if (phone.matches) {
      dialog.showModal();
      page.style.overflow = "hidden";
    } else dialog.show();
    // Start on the current choice, in view, without moving the page.
    const current = list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (current && list.current) {
      current.focus({ preventScroll: true });
      list.current.scrollTop = current.offsetTop - (list.current.clientHeight - current.offsetHeight) / 2;
    }
    // Turning the phone or resizing the window swaps the sheet and the panel, so start again from closed.
    phone.addEventListener("change", close);
    return () => {
      phone.removeEventListener("change", close);
      page.style.overflow = previousOverflow;
      dialog.close();
      // The choice that had the focus is already gone from the page, so the browser can't hand it back itself.
      opener?.focus({ preventScroll: true });
    };
  }, [open, close]);

  const pick = (next: string) => {
    close();
    if (next !== value) onChange(next);
  };

  const onListKey = (event: KeyboardEvent<HTMLUListElement>) => {
    const items = [...event.currentTarget.children] as HTMLElement[];
    const at = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (event.key === "ArrowDown") next = Math.min(at + 1, items.length - 1);
    else if (event.key === "ArrowUp") next = Math.max(at - 1, 0);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (options[at]) pick(options[at].value);
      return;
    } else if (event.key === "Tab") {
      // The sheet keeps Tab inside itself (it has a close button); the panel closes and Tab moves on from its button.
      if (!panel.current?.matches(":modal")) close();
      return;
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const letter = event.key.toLowerCase();
      const order = options.map((_, index) => (at + 1 + index) % options.length);
      next = order.find(index => options[index]!.label.toLowerCase().startsWith(letter)) ?? -1;
    }
    if (next === -1) return;
    event.preventDefault();
    items[next]?.focus();
  };

  return (
    <div ref={wrapper} className="vendor-menu">
      <button ref={button} type="button" className="vendor-menu-button" aria-haspopup="listbox" aria-expanded={open}
        aria-labelledby={`${id}-label ${id}-value`} data-active={value !== options[0]?.value || undefined}
        onClick={() => setOpen(current => !current)}
        onKeyDown={event => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          setOpen(true);
        }}>
        {icon}
        <span className="vendor-menu-text">
          <span id={`${id}-label`} className="vendor-menu-label">{label}</span>
          <span id={`${id}-value`} className="vendor-menu-value">{selected?.label}</span>
        </span>
        <ChevronDown className="vendor-menu-chevron" aria-hidden="true" />
      </button>

      <dialog ref={panel} className="vendor-menu-panel" aria-labelledby={`${id}-label`} onCancel={close}
        // A press on the backdrop lands on the <dialog> itself; its contents fill the rest of it.
        onClick={event => { if (event.target === event.currentTarget) close(); }}>
        {open && (
          <>
            <div className="vendor-menu-head">
              <p>{label}</p>
              <button type="button" onClick={close} aria-label="Close"><X aria-hidden="true" /></button>
            </div>
            <ul ref={list} role="listbox" aria-labelledby={`${id}-label`} className="vendor-menu-list" onKeyDown={onListKey}>
              {options.map(option => (
                <li key={option.value} role="option" tabIndex={-1} aria-selected={option === selected} onClick={() => pick(option.value)}>
                  {option.photo !== undefined && (
                    <span className="vendor-menu-photo" aria-hidden="true">
                      {option.photo ? <img src={sizedImage(option.photo, 96)} alt="" width={36} height={36} /> : <ShoppingBasket />}
                    </span>
                  )}
                  <span className="vendor-menu-option">{option.label}</span>
                  <span className="vendor-menu-tick" aria-hidden="true">{option === selected && <Check />}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </dialog>
    </div>
  );
}
