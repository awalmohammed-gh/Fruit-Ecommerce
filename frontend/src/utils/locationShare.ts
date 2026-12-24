/**
 * Live location sharing, kept outside any page so it goes on while the rider moves between the driver workspace's pages.
 * Module: utils. One of these runs in the app (components/Delivery/useLocationShare.ts), which says what it carries.
 *
 * createLocationShare(send) watches the phone's position while the rider has switched it on and carries something, and
 * sends it at most every SEND_EVERY for each delivery carried. It stops by itself when nothing is carried any more, when
 * the server says none of the deliveries is on the road (they were finished or moved), or when the phone refuses access.
 * A lost signal doesn't stop it: the phone keeps looking and goes on by itself.
 */
export const SEND_EVERY = 15_000;
/** GeolocationPositionError.PERMISSION_DENIED: the only problem that ends sharing. */
const REFUSED = 1;

/** Sends one position; answers false when the server says this delivery isn't on the road any more. */
type Send = (id: string, lat: number, lng: number) => Promise<boolean>;

export function createLocationShare(send: Send) {
  let carried: string[] = [];
  let sharing = false;
  let watch: number | null = null;
  const listeners = new Set<() => void>();

  const set = (value: boolean) => {
    if (sharing === value) return;
    sharing = value;
    for (const listener of listeners) listener();
  };
  const stop = () => {
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = null;
    set(false);
  };
  const carry = (ids: string[]) => {
    carried = ids;
    if (!ids.length) stop();
  };
  const start = (refused: () => void) => {
    if (sharing || !carried.length) return;
    let lastSent = 0;
    set(true);
    watch = navigator.geolocation.watchPosition(({ coords }) => {
      if (Date.now() - lastSent < SEND_EVERY) return;
      lastSent = Date.now();
      for (const id of carried) void send(id, coords.latitude, coords.longitude).then((onTheRoad) => {
        if (!onTheRoad) carry(carried.filter((other) => other !== id));
      });
    }, (problem) => {
      if (problem.code !== REFUSED) return;
      stop();
      refused();
    }, { enableHighAccuracy: true, maximumAge: 10_000 });
  };

  return {
    start, stop, carry,
    isSharing: () => sharing,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
