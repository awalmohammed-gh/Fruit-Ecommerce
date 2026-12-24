/**
 * System audit, step 6 (notices): a bell starts again with a fresh list when its owner's notice switches change.
 * The bell only asks the server for what is newer than its last answer, so without this the notices of a type that is
 * switched back on stayed away until the page was reloaded, although the settings say they will be there. The server's
 * side is in backend/tests/audit-step-6.test.ts.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const src = join(import.meta.dirname, "../src");
const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx"));

test("every bell whose owner has notice switches starts again when they change", () => {
  // Riders have no such switches (pages/delivery/DeliveryLayout.tsx).
  const bells = files.flatMap((file) => [...readFileSync(join(src, file), "utf8").matchAll(/<NotificationBell\b[^>]*account="(?:customer|admin)"[^>]*>/g)].map(([bell]) => ({ file, bell })));
  assert.equal(bells.length, 2, "the store's header and the admin header");
  for (const { file, bell } of bells) assert.match(bell, /version=\{noticeVersion\(/, file);
});
