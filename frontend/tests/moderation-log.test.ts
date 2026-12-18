/**
 * Tests for the moderation log wording (src/pages/admin/lib/moderationLog.ts): each decision's title and detail
 * line. Pure functions, no browser.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { entryDetail, entryTitle } from "../src/pages/admin/lib/moderationLog.ts";

const entry = (fields: object) => ({ key: "k", at: "2026-12-18T00:00:00Z", actor: "admin@example.test", kind: "seller" as const, action: "", ...fields });

test("each decision reads as a short title", () => {
  assert.equal(entryTitle(entry({ action: "status-changed", status: "approved" })), "Seller approved");
  assert.equal(entryTitle(entry({ action: "status-changed", status: "pending" })), "Application reopened for review");
  assert.equal(entryTitle(entry({ action: "status-changed" })), "Seller status changed");
  assert.equal(entryTitle(entry({ action: "trust-changed", trusted: true })), "Seller trusted: listings go live without review");
  assert.equal(entryTitle(entry({ action: "trust-changed", trusted: false })), "Trust removed: listings are reviewed again");
  assert.equal(entryTitle(entry({ kind: "listing", action: "product-moderated", moderationStatus: "removed" })), "Listing taken down");
  assert.equal(entryTitle(entry({ kind: "report", action: "reports-dismissed", count: 1 })), "Dismissed 1 shopper report");
  assert.equal(entryTitle(entry({ kind: "report", action: "reports-dismissed", count: 3 })), "Dismissed 3 shopper reports");
  assert.equal(entryTitle(entry({ kind: "promotion", action: "promotion-included" })), "Listing added to a promotion");
  assert.equal(entryTitle(entry({ kind: "promotion", action: "campaign-ended" })), "Campaign ended");
  assert.equal(entryTitle(entry({ action: "something-new" })), "Decision recorded");
});

test("reasons read as reasons, promotion notes as written", () => {
  assert.equal(entryDetail(entry({ action: "product-moderated", kind: "listing", reason: "Wrong photo." })), "Reason: Wrong photo.");
  assert.equal(entryDetail(entry({ kind: "promotion", action: "campaign-edited", reason: "Dates, headline" })), "Dates, headline");
  assert.equal(entryDetail(entry({ action: "status-changed", status: "approved" })), "");
});
