/**
 * AppNotices: the app's own notices at the bottom of every page (above any bottom bar on small screens): no connection
 * (with Try again), a new version (with Update now), the question to turn notifications on (PushQuestion) and the offer
 * to install the store as an app. Module: components/pwa; rendered once in App. See the JSDoc below for when each shows.
 * Hooks: useConnection, useUpdateState, useInstallState (pwa/), useSiteContent, the three sign-ins, useLocation.
 */
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { CloudOff, Download, RefreshCw, WifiOff, X } from "lucide-react";
import { checkConnection, OFFLINE_MESSAGE, UNREACHABLE_MESSAGE, useConnection } from "../../pwa/connection";
import { applyUpdate, useUpdateState } from "../../pwa/serviceWorker";
import { dismissInstallOffer, offeredWay, promptInstall, useInstallState, type InstallWay } from "../../pwa/install";
import { asksHere, mayAsk, placeAccount, pushPlace } from "../../pwa/pushQuestion";
import { InstallSteps } from "./InstallApp";
import NoticeCard, { NoticeButton } from "./NoticeCard";
import { bottomBarRoute, quietRoute } from "../../pwa/routes";
import { useSiteContent } from "../../hooks/useSiteContent";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { adminLocked } from "../../frontApisRoute/auth";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { usePartnerAuth } from "../../context/PartnerAuthContext";
import toast from "../toast/toast";

const PushQuestion = lazy(() => import("./PushQuestion"));

// The install offer appears only once someone is actually using the store: after this long, or a few pages.
const ENGAGED_AFTER_MS = 30_000;
const ENGAGED_AFTER_PAGES = 3;
// The notifications question comes on entering, once the page has had a moment to show.
const ASK_AFTER_MS = 2_000;

/**
 * The app's own notices, shown at the bottom of every page (above any bottom bar on small screens):
 *   - no connection, with Try again;
 *   - a new version, with Update now;
 *   - the question to turn notifications on, soon after someone signed in enters (pwa/pushQuestion.ts);
 *   - the offer to install the store as an app.
 * Only the connection notice shows on pages where someone is paying, signing in or filling in a form, and while
 * the store can't be reached (updates wait until it can). One notice at a time: the install offer waits for the others.
 */
export default function AppNotices() {
  const { pathname } = useLocation();
  const connection = useConnection();
  const update = useUpdateState();
  const install = useInstallState();
  // The admin sign-in counts as a sign-in page too; its address is secret, so it can't be in quietRoute's list.
  const { onSignInPage } = useAdminAuth();
  const quiet = quietRoute(pathname) || onSignInPage;
  const [updateLater, setUpdateLater] = useState(false);
  const [engaged, setEngaged] = useState(false);
  // Pages opened during this visit (counted while rendering, when the address changes).
  const [visit, setVisit] = useState({ pathname, pages: 1 });
  if (visit.pathname !== pathname) setVisit({ pathname, pages: visit.pages + 1 });
  const pages = visit.pages;

  useEffect(() => {
    const timer = setTimeout(() => setEngaged(true), ENGAGED_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (install.installed) toast.success("App installed", { description: "You'll find it on your home screen or in your apps." });
  }, [install.installed]);

  // Offered only while online: the new version's pages are downloaded as they are opened, so updating offline could
  // leave pages that can't load until the connection returns.
  const showUpdate = update !== "none" && !updateLater && !quiet && connection === "online";
  const ask = usePushAsk(pathname, connection === "online" && !showUpdate && !onSignInPage);
  const showInstall = offeredWay(install.way) && !install.dismissed && (engaged || pages >= ENGAGED_AFTER_PAGES) && !quiet && !showUpdate && !ask.shown && connection === "online";
  if (connection === "online" && !showUpdate && !showInstall && !ask.asking) return null;

  return (
    <div className={`pointer-events-none fixed z-90 left-[max(0.75rem,env(safe-area-inset-left))] right-[max(0.75rem,env(safe-area-inset-right))] flex flex-col gap-2 sm:left-auto sm:right-[max(1rem,env(safe-area-inset-right))] sm:w-100 ${bottomBarRoute(pathname)
      ? "bottom-[calc(5.5rem+env(safe-area-inset-bottom))] lg:bottom-[calc(1rem+env(safe-area-inset-bottom))]"
      : "bottom-[calc(0.75rem+var(--store-fixed-bottom)+var(--store-purchase-height))] sm:bottom-[calc(1rem+var(--store-fixed-bottom)+var(--store-purchase-height))]"}`}>
      {connection !== "online" && <ConnectionNotice unreachable={connection === "unreachable"} />}
      {showUpdate && <UpdateNotice ready={update === "ready"} onLater={() => setUpdateLater(true)} />}
      {ask.asking && <Suspense fallback={null}><PushQuestion key={ask.owner} place={ask.place} onShown={ask.onShown} onDone={ask.onDone} /></Suspense>}
      {showInstall && <InstallOffer way={install.way!} />}
    </div>
  );
}

/**
 * Whether to ask about notifications now, and whose. Each area of the site has its own sign-in; of the administrators
 * only the super admin receives push. `free`: no other notice is in the way.
 */
function usePushAsk(pathname: string, free: boolean) {
  const { user } = useCustomerAuth();
  const { partner } = usePartnerAuth();
  const { admin } = useAdminAuth();
  const place = pushPlace(pathname);
  const superAdmin = admin?.platformRole === "super-admin" && !adminLocked(admin) ? admin._id : undefined;
  const id = place === "admin" ? superAdmin : place === "delivery" ? partner?._id : user?._id;
  const owner = id ? `${placeAccount(place)}:${id}` : null;
  // Who may be asked (their moment has passed), who has the question open and who answered it, during this visit.
  const [ready, setReady] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [answered, setAnswered] = useState<string | null>(null);

  useEffect(() => {
    if (!owner) return;
    const timer = setTimeout(() => { if (mayAsk(placeAccount(place))) setReady(owner); }, ASK_AFTER_MS);
    return () => clearTimeout(timer);
  }, [owner, place]);
  const onShown = useCallback(() => setOpen(owner), [owner]);
  const onDone = useCallback(() => setAnswered(owner), [owner]);

  // mayAsk again: they may have turned notifications off in the settings since.
  const asking = free && !!owner && ready === owner && answered !== owner && asksHere(pathname) && mayAsk(placeAccount(place));
  return { asking, shown: asking && open === owner, owner, place, onShown, onDone };
}

function ConnectionNotice({ unreachable }: { unreachable: boolean }) {
  const [checking, setChecking] = useState(false);
  const retry = async () => {
    setChecking(true);
    await checkConnection();
    setChecking(false);
  };
  const Icon = unreachable ? CloudOff : WifiOff;
  return (
    <NoticeCard label="Connection status" tone="dark">
      <div role="status" aria-live="polite" className="flex items-start gap-3">
        <Icon className="size-5 mt-0.5 shrink-0 text-app-cream" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-semibold leading-snug">{unreachable ? UNREACHABLE_MESSAGE : OFFLINE_MESSAGE}</p>
          <p className="mt-1 text-ui-caption text-white/75 leading-relaxed">Placing orders, signing in and saving changes need a connection. Pages you've already opened may still show.</p>
        </div>
      </div>
      <div className="mt-3 flex justify-end">
        <button type="button" onClick={retry} disabled={checking} className="h-10 px-5 inline-flex items-center gap-2 rounded-full bg-white text-app-green text-ui-button font-semibold hover:bg-app-cream disabled:opacity-70 transition-colors">
          <RefreshCw className={`size-4 ${checking ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />
          {checking ? "Checking..." : "Try again"}
        </button>
      </div>
    </NoticeCard>
  );
}

function UpdateNotice({ ready, onLater }: { ready: boolean; onLater: () => void }) {
  const [updating, setUpdating] = useState(false);
  return (
    <NoticeCard label="App update">
      <div aria-live="polite" className="flex items-start gap-3">
        <RefreshCw className="size-5 mt-0.5 shrink-0 text-app-orange" aria-hidden="true" />
        <p className="font-medium leading-snug">{ready ? "A new version is ready. Reload to start using it." : "A new version is available. Update now for the latest improvements."}</p>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <NoticeButton onClick={onLater} disabled={updating}>Later</NoticeButton>
        <NoticeButton primary disabled={updating} onClick={() => { setUpdating(true); applyUpdate(); }}>
          {updating ? "Updating..." : ready ? "Reload" : "Update now"}
        </NoticeButton>
      </div>
    </NoticeCard>
  );
}

function InstallOffer({ way }: { way: Exclude<InstallWay, null> }) {
  const { data } = useSiteContent();
  const name = data?.seo?.siteName?.trim();
  const install = async () => {
    const outcome = await promptInstall();
    // "accepted" isn't success yet: the browser confirms with appinstalled, which shows its own message.
    if (outcome === "dismissed") dismissInstallOffer();
  };
  return (
    <NoticeCard label="Install the app">
      <div className="flex items-start gap-3">
        <Download className="size-5 mt-0.5 shrink-0 text-app-orange" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug">{name ? `Install the ${name} app` : "Install the app"}</p>
          <p className="mt-1 text-ui-caption text-app-text-light leading-relaxed">
            {way === "prompt" && "Open it straight from your home screen or desktop, in its own window."}
            {way !== "prompt" && <InstallSteps way={way} name={name || "GreenFarm"} />}
          </p>
        </div>
        <button type="button" onClick={dismissInstallOffer} aria-label="Close" className="-mt-1 -mr-1 size-9 shrink-0 inline-flex items-center justify-center rounded-full text-app-text-light hover:bg-app-cream-dark">
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <NoticeButton onClick={dismissInstallOffer}>{way === "prompt" ? "Not now" : "Got it"}</NoticeButton>
        {way === "prompt" && <NoticeButton primary onClick={install}><Download className="size-4" aria-hidden="true" />Install app</NoticeButton>}
      </div>
    </NoticeCard>
  );
}
