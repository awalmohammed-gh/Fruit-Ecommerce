/**
 * Site content hooks. Module: hooks.
 * useSiteContent: the storefront's admin-managed content (hero, banners, section text, store details), one request per
 * page load shared by every component that shows part of it (public data, kept in memory for the visit only).
 * refreshSiteContent: fetch again after an admin save, skipping the CDN's shared copy so the change shows at once.
 * useStoreContact: the store's phone, email and address, with GreenFarm's own details when one is left empty.
 */
import { useSyncExternalStore } from "react";
import { contentApi, type PublicContent } from "../frontApisRoute/content";
import { errorMessage } from "../components/toast/toast";

// The storefront's admin-managed content (hero, banners, section text, store details), shared by every
// component that shows part of it: one request per page load.
// useStoreContact gives the store's phone, email and address with GreenFarm's defaults, for the footer, the Help page
// and the product page, so they always show the same details.
// The backend owns these settings. Share the fetched copy in memory for this page visit only.
interface State { data: PublicContent | null; error: string | null }

let state: State = { data: null, error: null };
let requested = false;
// Set after an admin save: the next request skips the CDN's shared copy, so the admin sees the change at once.
let bypassCache = false;
let revision = 0;
const listeners = new Set<() => void>();
const publish = (next: State) => { state = next; listeners.forEach((listener) => listener()); };

function load() {
  if (requested) return;
  requested = true;
  const fresh = bypassCache;
  const current = revision;
  bypassCache = false;
  contentApi.site(fresh).then(
    (data) => {
      if (revision !== current) return;
      publish({ data, error: null });
    },
    (error: unknown) => {
      if (revision !== current) return;
      requested = false;
      bypassCache ||= fresh;
      publish({ data: state.data, error: errorMessage(error, "Unable to load the store content") });
    },
  );
}

// After the admin saves, so the store pages in this tab show the new content.
export function refreshSiteContent() {
  revision++;
  requested = false;
  bypassCache = true;
  if (listeners.size) load();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  load();
  return () => { listeners.delete(listener); };
};
const snapshot = () => state;

export function useSiteContent() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * The store's phone, email and address from Admin → Storefront → Store details. Until the settings load, or when one
 * is left empty, GreenFarm's own details are shown, so a page never shows a blank or placeholder contact.
 */
export function useStoreContact() {
  const store = useSiteContent().data?.store;
  return {
    phone: store?.phone || "024 152 9904",
    email: store?.email || "info@greenfarm.com",
    address: store?.address || "Spintex Road, Accra, Ghana",
  };
}
