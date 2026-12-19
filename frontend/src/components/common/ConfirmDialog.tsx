/**
 * ConfirmDialog: the shared "are you sure?" dialog for the storefront, the customer account and Seller Center
 * (Phase 15). Module: components/common. The admin, seller workspace and delivery portal keep their own dialogs
 * (components/admin/Modal's ConfirmDialog and components/Delivery/PortalDialog), which use their workspace styles.
 *
 * It replaces the browser's plain confirm() box, which can't be styled, reads "localhost says…" or the site
 * address as its title, and blocks the whole tab. Built on <dialog>, so the browser traps focus, Escape cancels
 * and the page behind can't be used. Focus goes back to the button that opened it.
 *
 * Props:
 * - open: shows or hides it. title / message: the question and what will happen.
 * - confirmLabel / cancelLabel ("Cancel" by default) / busyLabel (shown while the action runs).
 * - tone: "danger" (red, for cancelling or deleting) or "primary".
 * - busy: while true the buttons are disabled and Escape or the backdrop don't close it.
 * - look: "store" (GreenFarm storefront colours, the default) or "sellerCenter" (Seller Center's own buttons,
 *   from seller-center.css and onboarding.css, which every Seller Center page already loads).
 * - onConfirm / onClose.
 *
 * Usage pattern: keep a "confirming" state, open the dialog instead of calling confirm(), and run the action in
 * onConfirm. It decides nothing about access: the server checks every action again.
 */
import { useEffect, useId, useRef, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  busyLabel?: string;
  tone?: "danger" | "primary";
  busy?: boolean;
  look?: "store" | "sellerCenter";
  onConfirm: () => void;
  onClose: () => void;
}

const STORE = {
  dialog: "fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md max-h-[calc(100dvh-2rem)] border-0 p-6 sm:p-7 rounded-3xl bg-white text-app-text shadow-2xl overflow-y-auto backdrop:bg-black/45 backdrop:backdrop-blur-sm",
  title: "text-ui-section font-semibold text-app-text",
  message: "mt-2 text-ui-body text-app-text-light leading-relaxed",
  actions: "mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
  cancel: "min-h-11 px-5 rounded-xl border border-app-border text-ui-button font-medium text-app-text hover:bg-app-cream disabled:opacity-50",
  confirm: {
    danger: "min-h-11 px-5 rounded-xl bg-red-600 text-white text-ui-button font-medium hover:bg-red-700 disabled:opacity-60 inline-flex items-center justify-center gap-2",
    primary: "min-h-11 px-5 rounded-xl bg-app-green text-white text-ui-button font-medium hover:bg-app-green-light disabled:opacity-60 inline-flex items-center justify-center gap-2",
  },
};

const SELLER_CENTER = {
  dialog: "ob-dialog",
  title: "",
  message: "",
  actions: "ob-dialog-actions",
  cancel: "sc-button sc-button-ghost",
  // Seller Center has no red button; its primary button keeps the Seller Center branding for every action.
  confirm: { danger: "sc-button sc-button-primary", primary: "sc-button sc-button-primary" },
};

/** A modal confirmation; see the file comment for its props. */
export default function ConfirmDialog({
  open, title, message, confirmLabel, cancelLabel = "Cancel", busyLabel, tone = "danger", busy = false,
  look = "store", onConfirm, onClose,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const messageId = useId();
  const styles = look === "store" ? STORE : SELLER_CENTER;

  // Opens as a modal (focus trapped by the browser) and gives focus back to whatever opened it.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const opener = document.activeElement;
    if (!dialog.open) dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [open]);

  const cancel = () => { if (!busy) onClose(); };

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-describedby={messageId}
      onCancel={(event) => { event.preventDefault(); cancel(); }}
      // A click on the backdrop lands on the <dialog> itself, outside its box.
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        const outside = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
        if (event.target === event.currentTarget && outside) cancel();
      }}
    >
      {open && (
        <>
          <h2 id={titleId} className={styles.title}>{title}</h2>
          <div id={messageId} className={styles.message}>{typeof message === "string" ? <p>{message}</p> : message}</div>
          <div className={styles.actions}>
            <button type="button" className={styles.cancel} onClick={cancel} disabled={busy}>{cancelLabel}</button>
            <button type="button" className={styles.confirm[tone]} onClick={onConfirm} disabled={busy} aria-busy={busy}>
              {busy && look === "store" && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
              {busy && busyLabel ? busyLabel : confirmLabel}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
