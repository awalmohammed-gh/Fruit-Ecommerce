/**
 * How the Categories page opens and closes on phones: it glides up over the page the shopper is on, and slides back down
 * to show it again, while the header and the tabs stay still. Module: components/navbar. Used by MobileBottomNav.
 * Browsers with view transitions show both pages at once (styles: pages/categories.css). In others the page itself
 * moves (slide below): in once it is there, out before the address changes. Visitors who ask for less motion get neither.
 */
const LONGEST_WAIT_MS = 600;
const LONGEST_DOWNLOAD_MS = 1000;
let downloaded = false;
/** Downloads the page's code (once), as soon as a finger or the keyboard reaches the tab. App.tsx also does so when idle. */
export const prepareCategories = () => import("../../pages/Categories").then(() => { downloaded = true; }, () => { /* the page itself reports it */ });
const page = () => document.querySelector<HTMLElement>(".cats");

/** Resolves once the Categories page is there (or gone), or after a moment, so a slow page never freezes the screen. */
const settled = (open: boolean) => new Promise<void>((resolve) => {
  const done = () => { observer.disconnect(); clearTimeout(timer); resolve(); };
  const observer = new MutationObserver(() => { if (!!page() === open) done(); });
  const timer = setTimeout(done, LONGEST_WAIT_MS);
  observer.observe(document.body, { childList: true, subtree: true });
});

const HIDDEN = { opacity: 0, transform: "translateY(40vh)" }, SHOWN = { opacity: 1, transform: "none" };
/** Browsers without view transitions. */
async function slide(direction: "open" | "close", go: () => void) {
  if (direction === "close") {
    await page()?.animate([SHOWN, HIDDEN], { duration: 220, easing: "cubic-bezier(.4, 0, 1, 1)", fill: "forwards" }).finished.catch(() => {});
    go();
    return;
  }
  const opened = settled(true);
  go();
  await opened;
  await page()?.animate([HIDDEN, SHOWN], { duration: 300, easing: "cubic-bezier(.22, .8, .24, 1)" }).finished.catch(() => {});
}

let moving = false;
/**
 * @param direction open or close.
 * @param go changes the address. Always called exactly once, unless a move is already under way.
 */
export function moveCategories(direction: "open" | "close", go: () => void) {
  if (moving) return;
  // Not downloaded yet (a tap just after arriving): wait with the current page still usable, not frozen mid-move.
  if (direction === "open" && !downloaded) {
    moving = true;
    void Promise.race([prepareCategories(), new Promise((resolve) => setTimeout(resolve, LONGEST_DOWNLOAD_MS))])
      .then(() => { moving = false; if (downloaded) moveCategories(direction, go); else go(); });
    return;
  }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { go(); return; }
  if (!document.startViewTransition) {
    moving = true;
    void slide(direction, go).finally(() => { moving = false; });
    return;
  }
  moving = true;
  const root = document.documentElement;
  root.dataset.categories = direction;
  const transition = document.startViewTransition(() => {
    const changed = settled(direction === "open");
    go();
    return changed;
  });
  // Rejects when the browser skips the animation (a hidden tab, say); the page has still changed.
  transition.ready.catch(() => {});
  void transition.finished.catch(() => {}).then(() => { moving = false; delete root.dataset.categories; });
}
