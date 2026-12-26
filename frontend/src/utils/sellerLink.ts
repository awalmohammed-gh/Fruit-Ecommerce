/**
 * Where the storefront's selling link goes (components/navbar/useSellerLink.ts gives it a label and an icon).
 * Plain function, tested in frontend/tests/seller-link.test.ts.
 *
 * - signed out, or a shopper with no business: "become", the landing page /sell;
 * - an application pending or turned down: "application", the status page /sell/status;
 * - one approved or suspended business: "dashboard", straight to its workspace, without passing through /seller;
 * - several: "dashboard", the list of businesses at /seller;
 * - signed in but the businesses aren't known yet (the check is running, or failed): "home", /seller, which takes a
 *   seller to their dashboard and shows anyone else their next step. So a seller who clicks before the answer
 *   arrives never lands on the landing page.
 */
export type SellerStep = "become" | "application" | "dashboard" | "home";

/** The parts of a business the decision needs (frontApisRoute/vendors.ts Seller). */
export interface OwnBusiness { slug: string; status: string }

/**
 * @param signedIn whether a customer is signed in.
 * @param businesses their businesses (GET /api/vendors/mine), or undefined while unknown.
 */
export function sellerDestination(signedIn: boolean, businesses: readonly OwnBusiness[] | undefined): { step: SellerStep; path: string } {
  if (!signedIn) return { step: "become", path: "/sell" };
  if (!businesses) return { step: "home", path: "/seller" };
  const open = businesses.filter((business) => business.status === "approved" || business.status === "suspended");
  if (open.length === 1) return { step: "dashboard", path: `/seller/${encodeURIComponent(open[0]!.slug)}/overview` };
  if (open.length) return { step: "dashboard", path: "/seller" };
  if (businesses.length) return { step: "application", path: "/sell/status" };
  return { step: "become", path: "/sell" };
}
