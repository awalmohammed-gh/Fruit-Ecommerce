/** Restoring the admin sign-in after a refresh: only "signed out" signs the page out; a busy server is asked again. */
import assert from "node:assert/strict";
import test from "node:test";
import { RETRY_AFTER_MS, retryWait } from "../src/utils/signInCheck.ts";

test("a server error is asked again a few times, waiting longer each time, then the page gives up", () => {
  for (const status of [500, 502, 503, 504, 429, -1]) assert.equal(retryWait(status, 0), RETRY_AFTER_MS[0], String(status));
  assert.deepEqual(RETRY_AFTER_MS.map((_, tries) => retryWait(500, tries)), RETRY_AFTER_MS);
  assert.ok(RETRY_AFTER_MS.every((wait, index) => index === 0 || wait > RETRY_AFTER_MS[index - 1]!));
  assert.equal(retryWait(500, RETRY_AFTER_MS.length), null);
});

test("signed out, or no connection, is never asked again here", () => {
  assert.equal(retryWait(401, 0), null);
  assert.equal(retryWait(0, 0), null, "the page checks again when the connection is back");
});
