/**
 * AppNotices: the app's own notices at the bottom of every page (above any bottom bar on small screens): no connection
 * (with Try again), a new version (with Update now) and the offer to install the store as an app. Module:
 * components/pwa; rendered once in App. See the JSDoc below for when each one shows.
 * Hooks: useConnection, useUpdateState, useInstallState (pwa/), useSiteContent, useAdminAuth, useLocation.
 */
import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { CloudOff, Download, RefreshCw, WifiOff, X } from "lucide-react";
import { checkConnection, OFFLINE_MESSAGE, UNREACHABLE_MESSAGE, useConnection } from "../../pwa/connection";
import { applyUpdate, useUpdateState } from "../../pwa/serviceWorker";
import { dismissInstallOffer, offeredWay, promptInstall, useInstallState, type InstallWay } from "../../pwa/install";
import { InstallSteps } from "./InstallApp";
import { bottomBarRoute, quietRoute } from "../../pwa/routes";
import { useSiteContent } from "../../hooks/useSiteContent";
import { useAdminAuth } from "../../context/AdminAuthContext";
import toast from "../toast/toast";

// The install offer appears only once someone is actually using the store: after this long, or a few pages.
const ENGAGED_AFTER_MS = 30_000;
const ENGAGED_AFTER_PAGES = 3;

const primary = "h-10 px-5 inline-flex items-center justify-center gap-2 bg-app-green text-white text-ui-button font-semibold rounded-full hover:bg-app-green-light disabled:opacity-60 transition-colors";
const secondary = "h-10 px-4 inline-flex items-center justify-center text-ui-button font-semibold rounded-full text-app-green hover:bg-app-cream-dark transition-colors";

/**
 * The app's own notices, shown at the bottom of every page (above any bottom bar on small screens):
 *   - no connection, with Try again;
 *   - a new version, with Update now;
 *   - the offer to install the store as an app.
 * Only the connection notice shows on pages where someone is paying, signing in or filling in a form, and while
 * the store can't be reached (updates wait until it can).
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
  const showInstall = offeredWay(install.way) && !install.dismissed && (engaged || pages >= ENGAGED_AFTER_PAGES) && !quiet && !showUpdate && connection === "online";
  if (connection === "online" && !showUpdate && !showInstall) return null;

  return (
    <div className={`pointer-events-none fixed z-90 left-[max(0.75rem,env(safe-area-inset-left))] right-[max(0.75rem,env(safe-area-inset-right))] flex flex-col gap-2 sm:left-auto sm:right-[max(1rem,env(safe-area-inset-right))] sm:w-100 ${bottomBarRoute(pathname)
      ? "bottom-[calc(5.5rem+env(safe-area-inset-bottom))] lg:bottom-[calc(1rem+env(safe-area-inset-bottom))]"
      : "bottom-[calc(0.75rem+var(--store-fixed-bottom)+var(--store-purchase-height))] sm:bottom-[calc(1rem+var(--store-fixed-bottom)+var(--store-purchase-height))]"}`}>
      {connection !== "online" && <ConnectionNotice unreachable={connection === "unreachable"} />}
      {showUpdate && <UpdateNotice ready={update === "ready"} onLater={() => setUpdateLater(true)} />}
      {showInstall && <InstallOffer way={install.way!} />}
    </div>
  );
}

function Card({ label, children, tone = "light" }: { label: string; children: ReactNode; tone?: "light" | "dark" }) {
  return (
    <section aria-label={label} className={`gf-toast pointer-events-auto rounded-2xl border p-4 shadow-[0_18px_40px_-20px_rgba(27,48,34,.45)] ${tone === "dark" ? "bg-app-green border-app-green text-white" : "bg-white border-app-border text-app-green"}`}>
      {children}
    </section>
  );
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
    <Card label="Connection status" tone="dark">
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
    </Card>
  );
}

function UpdateNotice({ ready, onLater }: { ready: boolean; onLater: () => void }) {
  const [updating, setUpdating] = useState(false);
  return (
    <Card label="App update">
      <div aria-live="polite" className="flex items-start gap-3">
        <RefreshCw className="size-5 mt-0.5 shrink-0 text-app-orange" aria-hidden="true" />
        <p className="font-medium leading-snug">{ready ? "A new version is ready. Reload to start using it." : "A new version is available. Update now for the latest improvements."}</p>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={onLater} disabled={updating} className={secondary}>Later</button>
        <button type="button" disabled={updating} onClick={() => { setUpdating(true); applyUpdate(); }} className={primary}>
          {updating ? "Updating..." : ready ? "Reload" : "Update now"}
        </button>
      </div>
    </Card>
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
    <Card label="Install the app">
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
        <button type="button" onClick={dismissInstallOffer} className={secondary}>{way === "prompt" ? "Not now" : "Got it"}</button>
        {way === "prompt" && <button type="button" onClick={install} className={primary}><Download className="size-4" aria-hidden="true" />Install app</button>}
      </div>
    </Card>
  );
}
