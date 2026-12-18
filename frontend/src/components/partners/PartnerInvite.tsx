/**
 * PartnerInvite: after a few minutes on shop pages, invites the shopper to become a GreenFarm delivery partner.
 * Module: components/partners, mounted once in App.tsx. Hooks: useLocation, useNavigate, useAdminAuth.
 * Stays away from the admin, delivery partner and seller workspaces (/admin, /delivery*, /seller), and from pages
 * where someone is paying, signing in or filling in a form. The answer is kept locally (utils/partnerInvite).
 * No API calls; display only.
 */
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Bike } from "lucide-react";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { quietRoute } from "../../pwa/routes";
import { responsiveImage } from "../../utils/links";
import { answerPartnerInvite, inviteDue, PARTNER_INVITE_KEY, readPartnerInvite, type InviteAnswer } from "../../utils/partnerInvite";

const CHECK_EVERY_MS = 5000;

// Shop pages only: not the admin, delivery partner or seller areas, and never while someone is paying, signing in or
// filling in a form (the same pages the install offer waits on).
const allowedPage = (pathname: string) => !/^\/(admin|delivery-partner|delivery|seller)(\/|$)/.test(pathname) && !quietRoute(pathname);

/**
 * Invites shoppers to become a delivery partner after 3 minutes in the app (time with the page on screen).
 *   - Apply: opens the application form; asks again the next day unless an application is sent.
 *   - Not now: asks again the next day.
 *   - Remind me later (or Escape): asks again 8 to 10 minutes later.
 * Sending an application or signing in as a partner on this device stops it for good.
 */
export default function PartnerInvite() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { admin, onSignInPage } = useAdminAuth();
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const allowed = allowedPage(pathname) && !onSignInPage && !admin;

  // Time in the app with the page visible, counted from when it was opened (a reload starts again).
  const visible = useRef<{ total: number; since: number | null }>({ total: 0, since: null });
  useEffect(() => {
    visible.current.since = document.hidden ? null : Date.now();
    const onVisibility = () => {
      const clock = visible.current;
      if (document.hidden && clock.since !== null) { clock.total += Date.now() - clock.since; clock.since = null; }
      else if (!document.hidden && clock.since === null) clock.since = Date.now();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // Check every few seconds whether it's time. Another dialog (such as the sign-in) always goes first.
  useEffect(() => {
    if (open || !allowed) return;
    const check = () => {
      const now = Date.now();
      const clock = visible.current;
      const visibleMs = clock.total + (clock.since === null ? 0 : now - clock.since);
      if (!document.hidden && !document.querySelector("dialog[open]") && inviteDue(readPartnerInvite(), now, visibleMs)) setOpen(true);
    };
    check();
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [open, allowed]);

  // Answered in another tab: close here too.
  useEffect(() => {
    if (!open) return;
    const onStorage = (event: StorageEvent) => { if (event.key === PARTNER_INVITE_KEY) setOpen(false); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [open]);

  const answer = (choice: InviteAnswer) => {
    answerPartnerInvite(choice);
    setOpen(false);
    if (choice === "apply") navigate("/delivery-partner/apply");
  };

  // Leaving the page another way (the back button) counts as "remind me later".
  if (open && !allowed) answer("later");

  const photo = responsiveImage("/content/delivery-banner.jpg", 960, "(max-width: 479px) 100vw, 28rem");

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="partner-invite-title"
      aria-describedby="partner-invite-text"
      onCancel={(event) => { event.preventDefault(); answer("later"); }}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md max-h-[calc(100dvh-2rem)] border-0 p-0 rounded-3xl bg-app-cream text-app-text shadow-2xl overflow-y-auto backdrop:bg-black/45 backdrop:backdrop-blur-sm"
    >
      {open && (
        <div>
          <div className="relative h-36 sm:h-44 bg-app-green">
            <img {...photo} alt="" decoding="async" width={960} height={320} className="absolute inset-0 size-full object-cover object-right" />
          </div>
          <div className="px-5 py-6 sm:px-7 sm:py-7">
            <p className="mb-2 inline-flex items-center gap-2 text-ui-caption font-semibold text-app-orange">
              <Bike size={16} className="shrink-0" aria-hidden="true" /> Delivery partners
            </p>
            <h2 id="partner-invite-title" className="font-serif text-ui-section text-app-green">Become a GreenFarm delivery partner</h2>
            <p id="partner-invite-text" className="mt-2 text-ui-body text-app-text-light">
              Help GreenFarm deliver fresh groceries to homes across Accra. Apply online, then check your application any time with your reference number.
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <button type="button" onClick={() => answer("apply")}
                className="w-full min-h-11 py-3 bg-app-orange text-white font-semibold rounded-xl hover:bg-orange-600 transition-colors flex-center gap-2">
                Apply <ArrowRight className="size-4" aria-hidden="true" />
              </button>
              <button type="button" onClick={() => answer("later")}
                className="w-full min-h-11 py-3 border border-app-green/20 text-app-green font-semibold rounded-xl hover:bg-white transition-colors">
                Remind me later
              </button>
              <button type="button" onClick={() => answer("not-now")}
                className="w-full min-h-11 py-2.5 text-app-text-light font-semibold rounded-xl hover:bg-white hover:text-app-green transition-colors">
                Not now
              </button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
