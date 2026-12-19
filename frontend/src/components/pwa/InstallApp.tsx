/**
 * The "Install GreenFarm" button in the footer (InstallAppButton) and the per-browser steps (InstallSteps) for browsers
 * without an install prompt. Module: components/pwa. Unlike the automatic offer in AppNotices, the button is always
 * there until the store runs as the installed app. Hooks: useInstallState (pwa/install.ts), useSiteContent.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Download, EllipsisVertical, Share, SquarePlus, XIcon } from "lucide-react";
import { dismissInstallOffer, promptInstall, useInstallState, type InstallWay } from "../../pwa/install";
import { useSiteContent } from "../../hooks/useSiteContent";

type ManualWay = Exclude<InstallWay, "prompt" | null>;

/** How to install on this device, for browsers that have no install prompt the page can open. */
export function InstallSteps({ way, name }: { way: ManualWay; name: string }) {
  if (way === "ios") return <>Tap <Share className="inline size-4 align-[-3px]" aria-label="Share" /> Share, then <SquarePlus className="inline size-4 align-[-3px]" aria-hidden="true" /> Add to Home Screen.</>;
  if (way === "mac-safari") return <>In Safari's menu bar, choose File, then Add to Dock.</>;
  if (way === "menu") return <>Open your browser's menu <EllipsisVertical className="inline size-4 align-[-3px]" aria-label="(the three dots)" /> and choose Install app or Add to Home screen. On a computer you can also use the install icon at the right of the address bar.</>;
  return <>This browser can't install apps. Open {name} in Chrome, Edge or Safari to install it, or bookmark this page to come back quickly.</>;
}

/**
 * The always-available "Install GreenFarm" button (in the footer), unlike the automatic offer, which appears once
 * and respects "Not now". Where the browser has its own install prompt, the button opens it; everywhere else it
 * explains the steps for that browser. Hidden once the store is running as the installed app.
 * children: the button's own icon and words, in place of "Install GreenFarm".
 */
export default function InstallAppButton({ className = "", children }: { className?: string; children?: ReactNode }) {
  const { way } = useInstallState();
  const { data } = useSiteContent();
  const name = data?.seo?.siteName?.trim() || "GreenFarm";
  const [steps, setSteps] = useState<ManualWay | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!steps || !dialog) return;
    const previousFocus = document.activeElement;
    dialog.showModal();
    doneRef.current?.focus();
    return () => {
      dialog.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [steps]);

  if (!way) return null;
  const install = async () => {
    if (way !== "prompt") return setSteps(way);
    const outcome = await promptInstall();
    // Saying no here counts like "Not now" on the offer, so it isn't asked again unprompted for a while.
    if (outcome === "dismissed") dismissInstallOffer();
    // The prompt was already used or has gone: show the menu steps instead of doing nothing.
    if (outcome === "unavailable") setSteps("menu");
  };

  return (
    <>
      <button type="button" onClick={install} className={className}>
        {children ?? <><Download size={15} aria-hidden="true" /> Install {name}</>}
      </button>
      {/* On the page itself, not inside the footer, so the footer's own styles never reach it. */}
      {createPortal(<dialog
        ref={dialogRef}
        aria-labelledby="install-app-title"
        onCancel={(event) => { event.preventDefault(); setSteps(null); }}
        onClick={(event) => { if (event.target === event.currentTarget) setSteps(null); }}
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm max-h-[calc(100dvh-2rem)] border-0 p-0 rounded-3xl bg-app-cream text-app-text shadow-2xl overflow-y-auto backdrop:bg-black/45 backdrop:backdrop-blur-sm"
      >
        {steps && (
          <div className="relative px-6 pt-8 pb-6 text-center">
            <button type="button" aria-label="Close" onClick={() => setSteps(null)} className="absolute top-3 right-3 size-11 flex-center rounded-full hover:bg-white transition-colors">
              <XIcon className="size-5" aria-hidden="true" />
            </button>
            <img src="/icons/pwa-192.png" alt="" width={64} height={64} className="mx-auto mb-4 size-16" />
            <h2 id="install-app-title" className="text-xl font-bold text-app-green">{steps === "unsupported" ? `Get the ${name} app` : `Install ${name}`}</h2>
            <p className="mt-2 text-ui-body text-app-text-light leading-relaxed"><InstallSteps way={steps} name={name} /></p>
            <button ref={doneRef} type="button" onClick={() => setSteps(null)} className="mt-6 h-11 w-full rounded-full bg-app-green text-white text-ui-button font-semibold hover:bg-app-green-light transition-colors">Got it</button>
          </div>
        )}
      </dialog>, document.body)}
    </>
  );
}
