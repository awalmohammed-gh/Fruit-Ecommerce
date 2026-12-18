/**
 * "Report this listing" on the product page (Phase 10, step 3). Module: storefront, marketplace moderation.
 *
 * Props: product (its ID and name) and seller (name and slug). Shown only for independent sellers' listings: GreenFarm's
 * own products are handled by GreenFarm support (the server refuses them too).
 * State: open (the dialog), reason, note, busy, error, done (the server's thank-you, or its "already reported" answer).
 * Hooks: useCustomerAuth (signed-out shoppers get a sign-in link that brings them back), useLocation.
 * API call: listingReportsApi.report. Loading: the send button shows progress and the form is locked; errors appear
 * in the dialog (role="alert"); success replaces the form with GreenFarm's reply.
 *
 * Security and privacy: display only. The server checks the shopper is signed in, the listing is in the store,
 * allows one open report per shopper per listing and rate-limits reports. The seller never learns who reported.
 * Reusable on any page showing one public listing.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { FlagIcon, LoaderCircleIcon, XIcon } from "lucide-react";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { ApiError } from "../../frontApisRoute/client";
import { errorMessage } from "../toast/toast";
import { listingReportsApi, reportReasons, type ReportReason } from "../../frontApisRoute/listingReports";

// GreenFarm's own store (backend ensureGreenFarmVendor). Its products aren't reported through the seller queue.
const GREENFARM_STORE = "greenfarm";

interface Props {
  product: { _id: string; name: string };
  seller?: { name: string; slug: string };
}

export default function ReportListing({ product, seller }: Props) {
  const { user } = useCustomerAuth();
  const location = useLocation();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const previousFocus = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [open]);

  if (!seller || seller.slug === GREENFARM_STORE) return null;

  const linkClass = "inline-flex items-center gap-1.5 text-ui-caption text-app-text-light underline-offset-4 hover:text-app-green hover:underline";
  if (!user) return (
    <Link to="/login" state={{ from: location.pathname + location.search + location.hash }} className={linkClass}>
      <FlagIcon className="size-3.5" aria-hidden="true" />Sign in to report this listing
    </Link>
  );

  const close = () => { if (busy) return; setOpen(false); setError(""); if (done) { setDone(""); setReason(""); setNote(""); } };

  async function send() {
    if (busy) return;
    if (!reason) { setError("Choose what's wrong with this listing."); return; }
    if (reason === "other" && !note.trim()) { setError("Tell us what's wrong with this listing."); return; }
    setBusy(true);
    setError("");
    try {
      const { message } = await listingReportsApi.report(product._id, reason, note.trim());
      setDone(message);
    } catch (failure) {
      // Already reported: tell them it's in hand rather than showing an error.
      if (failure instanceof ApiError && failure.status === 409) setDone(failure.message);
      else setError(errorMessage(failure, "We couldn't send your report. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className={linkClass} onClick={() => setOpen(true)}>
        <FlagIcon className="size-3.5" aria-hidden="true" />Report this listing
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onCancel={(event) => { event.preventDefault(); close(); }}
        onClick={(event) => { if (event.target === event.currentTarget) close(); }}
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md max-h-[calc(100dvh-2rem)] border-0 p-0 rounded-3xl bg-app-cream text-app-text shadow-2xl overflow-y-auto backdrop:bg-black/45 backdrop:backdrop-blur-sm"
      >
        {open && (
          <div className="relative px-5 py-7 sm:px-7">
            <button type="button" aria-label="Close" onClick={close} disabled={busy}
              className="absolute top-3 right-3 size-11 flex-center rounded-full hover:bg-white transition-colors disabled:opacity-40">
              <XIcon className="size-5" aria-hidden="true" />
            </button>
            <h2 id={titleId} className="font-serif text-ui-section text-app-green pr-10">Report this listing</h2>
            {done ? (
              <>
                <p role="status" className="mt-4 text-ui-body">{done}</p>
                <button type="button" onClick={close} className="mt-6 w-full min-h-11 rounded-full bg-app-green px-5 text-ui-button font-semibold text-white hover:bg-app-green-light">Close</button>
              </>
            ) : (
              <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
                <p className="mt-2 text-ui-body text-app-text-light">
                  Tell GreenFarm what's wrong with <strong className="text-app-text">{product.name}</strong> from {seller.name}. The seller won't see who reported it.
                </p>
                <fieldset className="mt-5" disabled={busy}>
                  <legend className="text-ui-label font-semibold">What's wrong?</legend>
                  <div className="mt-2 grid gap-1.5">
                    {reportReasons.map(option => (
                      <label key={option.value} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-xl border border-app-border bg-white px-3 text-ui-body has-[:checked]:border-app-green has-[:checked]:bg-app-green/5">
                        <input type="radio" name="report-reason" value={option.value} checked={reason === option.value}
                          onChange={() => { setReason(option.value); setError(""); }} className="accent-app-green" />
                        {option.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label className="mt-4 block">
                  <span className="text-ui-label font-semibold">Details {reason === "other" ? "" : <span className="font-normal text-app-text-light">(optional)</span>}</span>
                  <textarea value={note} onChange={(event) => { setNote(event.target.value); setError(""); }} maxLength={500} rows={3} disabled={busy}
                    className="mt-1.5 block w-full rounded-xl border border-app-border bg-white p-3 text-ui-body focus:border-app-green focus:outline-none" />
                </label>
                {error && <p role="alert" className="mt-3 text-ui-caption text-red-700">{error}</p>}
                <button type="submit" disabled={busy}
                  className="mt-5 inline-flex w-full min-h-11 items-center justify-center gap-2 rounded-full bg-app-green px-5 text-ui-button font-semibold text-white hover:bg-app-green-light disabled:opacity-60">
                  {busy && <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" />}Send report
                </button>
              </form>
            )}
          </div>
        )}
      </dialog>
    </>
  );
}
