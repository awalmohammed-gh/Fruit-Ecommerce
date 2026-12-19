/**
 * StoreNotFound: the store's not-found page inside the store layout. Module: routes. See the JSDoc below.
 */
import AppLayout from "../layout/AppLayout";
import NotFound from "../pages/NotFound";

/**
 * The store's ordinary not-found page, with its header and footer, for addresses that must look as if they don't
 * exist: admin pages while nobody is signed in, and unknown addresses that aren't the secret admin sign-in.
 */
export default function StoreNotFound() {
  return <AppLayout><NotFound /></AppLayout>;
}
