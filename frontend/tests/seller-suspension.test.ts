/**
 * Suspending a seller on the admin seller page (audit 2026-12-26, GF-19): the reason is required, the choice for orders
 * still at the shop is asked only when there are some, and it reaches the server. Source files only; no browser.
 * The server's own rules are tested in backend/tests/seller-suspension.test.ts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("suspending needs a reason, and a choice when orders are still at the shop", () => {
  const panel = read("pages/admin/components/VendorProfile.tsx");
  assert.match(panel, /if \(suspending && !reason\.trim\(\)\) \{ setError\('Add a reason for the suspension\. The seller sees it\.'\); return; \}/);
  assert.match(panel, /if \(suspending && \(detail\.data\?\.openOrders\?\.atSeller \?\? 0\) > 0 && !orders\)/);
  assert.match(panel, /vendorReviewApi\.review\(id, status, reason\.trim\(\), suspending && orders \? orders : undefined\)/);
  // The two choices, and no question at all for a seller without orders at the shop.
  assert.match(panel, /onChange=\{\(\) => onChoice\('cancel'\)\}/);
  assert.match(panel, /onChange=\{\(\) => onChoice\('keep'\)\}/);
  assert.match(panel, /if \(!atSeller\) return <p>/);
  assert.doesNotMatch(panel, /Use Orders and Delivery Assignments to handle work already in progress/);
});

test("the choice is sent as openOrders only when one was made", () => {
  const api = read("frontApisRoute/vendors.ts");
  assert.match(api, /json\("PATCH", \{ status, reason, \.\.\.\(openOrders && \{ openOrders \}\) \}\)/);
  assert.match(api, /export type SuspendedOrders = "cancel" \| "keep";/);
});
