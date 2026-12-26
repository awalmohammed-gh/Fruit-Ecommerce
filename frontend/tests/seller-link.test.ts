/**
 * The selling link (2026-12-26): a customer who is also a seller goes straight to their dashboard, never to the
 * "Become a Seller" landing page (/sell), also before their businesses have loaded and from the tablet menu.
 * Pure function plus source checks (the hook and the menus use React).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { sellerDestination } from "../src/utils/sellerLink.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const business = (slug: string, status: string) => ({ slug, status });

test("signed out, or a shopper with no business: the landing page", () => {
  assert.deepEqual(sellerDestination(false, undefined), { step: "become", path: "/sell" });
  assert.deepEqual(sellerDestination(false, [business("lake-farm", "approved")]), { step: "become", path: "/sell" });
  assert.deepEqual(sellerDestination(true, []), { step: "become", path: "/sell" });
});

test("signed in while the businesses are still loading (or failed): /seller, never the landing page", () => {
  assert.deepEqual(sellerDestination(true, undefined), { step: "home", path: "/seller" });
});

test("one approved or suspended business: straight to its own dashboard", () => {
  assert.deepEqual(sellerDestination(true, [business("lake-farm", "approved")]), { step: "dashboard", path: "/seller/lake-farm/overview" });
  assert.deepEqual(sellerDestination(true, [business("lake-farm", "suspended")]), { step: "dashboard", path: "/seller/lake-farm/overview" });
  // A pending second application doesn't hide the open business.
  assert.deepEqual(sellerDestination(true, [business("new-shop", "pending"), business("lake-farm", "approved")]), { step: "dashboard", path: "/seller/lake-farm/overview" });
  assert.equal(sellerDestination(true, [business("a b", "approved")]).path, "/seller/a%20b/overview");
});

test("several open businesses: the list at /seller", () => {
  assert.deepEqual(sellerDestination(true, [business("a", "approved"), business("b", "suspended")]), { step: "dashboard", path: "/seller" });
});

test("only an application (pending or turned down): its status page", () => {
  assert.deepEqual(sellerDestination(true, [business("new-shop", "pending")]), { step: "application", path: "/sell/status" });
  assert.deepEqual(sellerDestination(true, [business("new-shop", "rejected")]), { step: "application", path: "/sell/status" });
});

test("the hook uses the one rule and has no signed-in default of /sell", () => {
  const hook = read("src/components/navbar/useSellerLink.ts");
  assert.match(hook, /sellerLinkFor\(Boolean\(user\), businesses\.data\?\.vendors\)/);
  assert.match(hook, /sellerDestination\(signedIn, vendors\)/);
  assert.doesNotMatch(hook, /path: "\/sell"/);
});

test("the tablet menu's selling entry follows the visitor, and the header passes it in", () => {
  assert.match(read("src/components/navbar/MobileMenu.tsx"), /page\.path === "\/sell" \? selling : page/);
  assert.match(read("src/layout/Navbar.tsx"), /<MobileMenu[^>]*selling=\{selling\.link\}/);
});
