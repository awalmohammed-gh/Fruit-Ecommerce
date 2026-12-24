/**
 * Live location sharing, kept outside any page so it goes on while the rider moves between the driver workspace's pages.
 * Module: utils. One of these runs in the app (components/Delivery/useLocationShare.ts), which says what it carries.
 *
 * Nobody switches it on or off: it starts when the rider carries something and ends when nothing is carried any more.
 * createLocationShare(send, refused) watches the phone's position and sends it at most every SEND_EVERY for each delivery
 * carried. A lost signal doesn't stop it: the phone keeps looking and goes on by itself. Only the phone refusing access
 * does ("blocked"); then `refused` runs once, and start() tries again when the rider asks.
 *
 * findMe asks once where the phone is, for the road to the next address (components/Delivery/DirectionsButton.tsx).
 */
import type { Position } from "./delivery.ts";

export const SEND_EVERY = 15_000;
/** GeolocationPositionError.PERMISSION_DENIED: the only problem that ends sharing. */
const REFUSED = 1;

/** off: nothing is carried. on: customers can follow. blocked: something is carried, but the phone refuses its position. */
export type ShareState = "off" | "on" | "blocked";
/** Sends one position; answers false when the server says this delivery isn't on the road any more. */
type Send = (id: string, lat: number, lng: number) => Promise<boolean>;

export function createLocationShare(send: Send, refused: () => void) {
  let carried: string[] = [];
  let state: ShareState = "off";
  let watch: number | null = null;
  const listeners = new Set<() => void>();

  const end = (next: ShareState) => {
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = null;
    set(next);
  };
  const set = (next: ShareState) => {
    if (state === next) return;
    state = next;
    for (const listener of listeners) listener();
  };
  const block = () => { end("blocked"); refused(); };
  const start = () => {
    if (state === "on" || !carried.length) return;
    if (!("geolocation" in navigator)) return block();
    let lastSent = 0;
    set("on");
    watch = navigator.geolocation.watchPosition(({ coords }) => {
      if (Date.now() - lastSent < SEND_EVERY) return;
      lastSent = Date.now();
      for (const id of carried) void send(id, coords.latitude, coords.longitude).then((onTheRoad) => {
        if (!onTheRoad) carry(carried.filter((other) => other !== id));
      });
    }, (problem) => { if (problem.code === REFUSED) block(); }, { enableHighAccuracy: true, maximumAge: 10_000 });
  };
  /** What the rider carries now. The first delivery starts the sharing; with none left it ends. */
  const carry = (ids: string[]) => {
    carried = ids;
    if (!ids.length) end("off");
    else if (state === "off") start();
  };

  return {
    start, carry,
    /** Signed out: nothing is carried here any more. */
    stop: () => carry([]),
    state: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

/** Where this phone is now, or null when it refuses, finds nothing or hasn't been allowed within FIND_WITHIN. */
const FIND_WITHIN = 10_000;
export function findMe(): Promise<Position | null> {
  return new Promise((found) => {
    if (!("geolocation" in navigator)) return found(null);
    // The phone's own timeout starts only after the rider has answered its question, so this one covers both.
    setTimeout(() => found(null), FIND_WITHIN);
    navigator.geolocation.getCurrentPosition(({ coords }) => found({ lat: coords.latitude, lng: coords.longitude }), () => found(null),
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: FIND_WITHIN });
  });
}
