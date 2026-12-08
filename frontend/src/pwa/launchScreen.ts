/**
 * The installed app's launch screen (#launch-screen in index.html): the logo fading in inside a drawing ring, on the
 * store's cream background. It is plain HTML and CSS so it appears before any script runs; this module removes it.
 *
 *   - Only the installed app shows it (its styles in index.html hide it in a browser tab), and only on a cold
 *     launch: once per visit. A reload in the same visit (e.g. after Update now) clears it as soon as the app is up.
 *   - It never holds the app back: the app loads and renders underneath from the start. The screen only stays long
 *     enough for its animation to finish (MIN_MS from launch), and leaves straight away if loading took longer.
 *   - It never waits for the API, so a slow or failed request can't keep it up; the pages show their own loading
 *     and error states. If this script never runs at all, a CSS failsafe hides the screen after 3 seconds.
 *   - Reduced motion: no animation, and no minimum time.
 *   - The address, scroll position and history are untouched: it is only a layer on top.
 */
const MIN_MS = 800;
const LEAVE_MS = 280;
const LAUNCHED_KEY = "greenfarm.launched";

/** How much longer the launch screen should stay once the app is showing. */
export function launchScreenDelay({ elapsed, warm, reducedMotion }: { elapsed: number; warm: boolean; reducedMotion: boolean }) {
  if (warm || reducedMotion) return 0;
  return Math.max(0, Math.round(MIN_MS - elapsed));
}

let finished = false;

/** Call once the app has rendered. Safe to call more than once. */
export function finishLaunchScreen() {
  if (finished || typeof document === "undefined") return;
  finished = true;
  const screen = document.getElementById("launch-screen");
  if (!screen) return;
  // Hidden (a browser tab, not the installed app): just take it out of the page.
  if (getComputedStyle(screen).display === "none") { screen.remove(); return; }
  let warm = false;
  try {
    warm = sessionStorage.getItem(LAUNCHED_KEY) === "1";
    sessionStorage.setItem(LAUNCHED_KEY, "1");
  } catch { /* Storage blocked: treat as a cold launch. */ }
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const delay = launchScreenDelay({ elapsed: performance.now(), warm, reducedMotion });
  setTimeout(() => {
    screen.classList.add("is-leaving");
    setTimeout(() => screen.remove(), reducedMotion ? 0 : LEAVE_MS);
  }, delay);
}
