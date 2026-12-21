/**
 * Live changes: open screens load their data again by themselves when someone else changes it, without a refresh and
 * without a live connection (the site runs on Vercel, which can't hold one open). Module: utils; used through
 * hooks/useLiveChanges.ts by the admin, seller and rider screens (orders, products and stock, deliveries, sellers,
 * pre-orders, and a member's own business).
 *
 * How it works:
 * - The server answers GET /api/admin/overview/changes, /api/vendors/:slug/changes, /api/vendors/mine/changes or
 *   /api/delivery/changes with one "change mark" per area the person may see, e.g. { orders: "1766340000000" }: the time of the newest change, never any data
 *   (backend/services/liveChanges.ts).
 * - One ChangeWatcher per signed-in person (per admin account, per seller business, per member, per rider) asks every 10 seconds while the tab
 *   is visible, and once more as soon as the tab comes back. However many screens listen, it is one request.
 * - When an area's mark moves, every screen listening to that area runs its reload, which loads its own data through its
 *   normal, permission-checked request. A screen that follows several areas reloads once, however many moved. The first
 *   answer only sets the starting point: nothing reloads for it.
 * - While someone is typing in a field, the screen waits until they leave it (hooks/useLiveChanges.ts, isEditing).
 * - Nothing is asked while nobody listens or the tab is hidden; a failed check (offline, signed out) is skipped quietly.
 *
 * Load: one tiny request per person every 10 s while a screen that uses it is open and visible. The server answers it
 * from a database index alone.
 */
import { PUSH_EVENT } from "./navBadges.ts";

/**
 * The areas a screen can listen to. Phase 1: orders; phase 2: products (listings, prices, stock, moderation); phase 3:
 * deliveries (assignments and rider records), sellers (submitted applications and businesses) and business (a member's
 * own memberships and businesses).
 */
export type LiveArea = "orders" | "products" | "deliveries" | "sellers" | "business";
/** One mark per area the person may see; an area they may not see is missing. */
export type ChangeMarks = Partial<Record<LiveArea, string>>;

/** How often an open, visible screen asks whether anything changed. */
export const CHECK_EVERY = 10_000;
/** Coming back to the tab checks at once, unless a check ran this recently. */
const RECHECK_AFTER = 2_000;

/**
 * The areas whose mark moved between two answers. Nothing for the first answer (no `before`), and nothing for an area
 * that was missing before (it became visible; the screen loaded it already).
 */
export function movedAreas(before: ChangeMarks | null, next: ChangeMarks): LiveArea[] {
  if (!before) return [];
  return (Object.keys(next) as LiveArea[]).filter((area) => before[area] !== undefined && next[area] !== before[area]);
}

/** The parts of a focused element that tell whether someone is typing in it. */
export interface FocusedElement { tagName?: string; type?: string; isContentEditable?: boolean; readOnly?: boolean; disabled?: boolean }
/** Input types that are pressed or picked, not typed in: a reload never interrupts them. */
const NOT_TYPED = new Set(["button", "submit", "reset", "checkbox", "radio", "range", "color", "file", "image"]);

/**
 * Whether someone is typing in the focused element: a text box, number box, text area, select or editable text.
 * A screen waits until they leave it before loading new data, so nothing they type is lost or jumps.
 */
export function isEditing(element: FocusedElement | null | undefined): boolean {
  if (!element || element.disabled || element.readOnly) return false;
  if (element.isContentEditable) return true;
  const tag = element.tagName?.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  return tag === "INPUT" && !NOT_TYPED.has((element.type ?? "text").toLowerCase());
}

/** What the watcher needs from the browser; tests pass their own. */
export interface WatchClock {
  now(): number;
  visible(): boolean;
  /** Runs `run` every `ms`; returns a function that stops it. */
  every(run: () => void, ms: number): () => void;
  /** Runs `run` whenever the tab becomes visible; returns a function that stops it. */
  onVisible(run: () => void): () => void;
  /** Runs `run` when a push notification arrives while the tab is open (optional: tests may leave it out). */
  onPush?(run: () => void): () => void;
}

export const browserClock: WatchClock = {
  now: () => Date.now(),
  visible: () => document.visibilityState === "visible",
  every: (run, ms) => {
    const timer = window.setInterval(run, ms);
    return () => window.clearInterval(timer);
  },
  onVisible: (run) => {
    const changed = () => { if (document.visibilityState === "visible") run(); };
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  },
  onPush: (run) => {
    window.addEventListener(PUSH_EVENT, run);
    return () => window.removeEventListener(PUSH_EVENT, run);
  },
};

/** Watches one person's change marks and tells the screens listening to an area when its mark moves. */
export class ChangeWatcher {
  private readonly load: () => Promise<ChangeMarks>;
  private readonly clock: WatchClock;
  private readonly interval: number;
  private readonly listeners = new Map<LiveArea, Set<() => void>>();
  private marks: ChangeMarks | null = null;
  private stopTimers: (() => void) | null = null;
  private running: { round: number; done: Promise<void> } | null = null;
  private lastCheck = 0;
  // Bumped on every stop, so an answer that arrives after everyone stopped listening is ignored.
  private round = 0;

  constructor(load: () => Promise<ChangeMarks>, clock: WatchClock = browserClock, interval = CHECK_EVERY) {
    this.load = load;
    this.clock = clock;
    this.interval = interval;
  }

  /** Calls `listener` whenever `area`'s mark moves. Returns a function that stops listening. */
  subscribe(area: LiveArea, listener: () => void): () => void {
    const first = this.listenerCount() === 0;
    const set = this.listeners.get(area) ?? new Set();
    set.add(listener);
    this.listeners.set(area, set);
    if (first) this.start();
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(area);
      if (this.listenerCount() === 0) this.stop();
    };
  }

  /** Asks once (skipped while hidden, and joined to a check already running). */
  check(): Promise<void> {
    if (this.running?.round === this.round) return this.running.done;
    if (!this.clock.visible()) return Promise.resolve();
    const round = this.round;
    this.lastCheck = this.clock.now();
    const done: Promise<void> = this.load().then(
      (next) => {
        if (round !== this.round) return;
        const moved = movedAreas(this.marks, next);
        this.marks = next;
        // A listener on several areas runs once, however many of them moved.
        const due = new Set<() => void>();
        for (const area of moved) for (const listener of this.listeners.get(area) ?? []) due.add(listener);
        for (const listener of due) listener();
      },
      () => undefined, // offline or signed out: try again at the next check
    ).finally(() => { if (this.running?.done === done) this.running = null; });
    this.running = { round, done };
    return done;
  }

  private listenerCount() {
    let count = 0;
    for (const set of this.listeners.values()) count += set.size;
    return count;
  }

  private start() {
    const stopEvery = this.clock.every(() => { void this.check(); }, this.interval);
    const stopVisible = this.clock.onVisible(() => {
      if (this.clock.now() - this.lastCheck >= RECHECK_AFTER) void this.check();
    });
    // A push means something just changed for this person: check now rather than at the next tick.
    const stopPush = this.clock.onPush?.(() => { void this.check(); }) ?? (() => undefined);
    this.stopTimers = () => { stopEvery(); stopVisible(); stopPush(); };
    void this.check();
  }

  private stop() {
    this.stopTimers?.();
    this.stopTimers = null;
    // The next screen to listen loads its own data, so it starts from a fresh mark.
    this.marks = null;
    this.round += 1;
  }
}

const watchers = new Map<string, ChangeWatcher>();

/**
 * The one watcher for `key` (an account, business, member or rider), made on first use. `load` asks the server for the
 * marks; `every` (ms, default CHECK_EVERY) is how often, fixed when the watcher is made.
 */
export function changeWatcher(key: string, load: () => Promise<ChangeMarks>, every = CHECK_EVERY): ChangeWatcher {
  let watcher = watchers.get(key);
  if (!watcher) {
    watcher = new ChangeWatcher(load, browserClock, every);
    watchers.set(key, watcher);
  }
  return watcher;
}
