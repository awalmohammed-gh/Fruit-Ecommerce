/** Tests for the sellers' boost flyer (src/utils/boostFlyer.ts), also that server and website agree. No browser. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { closedKey, contentOf, DEFAULT_PICTURE, FLYER_LIMITS, flyerProblem, isClosed, isWide, MIN_PICTURE, previewOf, sameContent, savedHeight } from "../src/utils/boostFlyer.ts";
import { sizedImage } from "../src/utils/links.ts";

const flyer = { headline: "Sale", description: "Boost now", image: DEFAULT_PICTURE, wide: true, product: { enabled: true, label: "Boost" }, store: { enabled: true, label: "Store" } };

test("closing hides that version only, for that business only", () => {
  assert.equal(isClosed("3", 3), true);
  for (const saved of [null, "", "2", "4", "x"]) assert.equal(isClosed(saved, 3), false, String(saved));
  assert.notEqual(closedKey("lake-farm"), closedKey("hill-farm"));
});

test("an odd saved height keeps no space", () => {
  assert.deepEqual(["292", "428.5", null, "", "x", "0", "-5", "99999"].map(savedHeight), [292, 428.5, 0, 0, 0, 0, 0, 0]);
});

test("banner shapes fill the flyer, others stand beside the words", () => {
  assert.deepEqual([isWide(2000, 667), isWide(2200, 1000), isWide(1920, 1080), isWide(800, 800), isWide(600, 1200)], [true, true, false, false, false]);
});

test("the form says what is wrong", () => {
  assert.equal(flyerProblem(flyer), "");
  assert.match(flyerProblem({ ...flyer, headline: "  " }), /headline/);
  assert.match(flyerProblem({ ...flyer, description: "" }), /description/);
  assert.match(flyerProblem({ ...flyer, store: { enabled: false, label: "" } }), /name/);
  assert.match(flyerProblem({ ...flyer, headline: "<b>" }), /plain words/);
  assert.match(flyerProblem({ ...flyer, product: { enabled: false, label: "a" }, store: { enabled: false, label: "b" } }), /at least one/);
});

test("the preview has only the buttons that are on, and saving details don't count as changes", () => {
  assert.deepEqual(previewOf({ ...flyer, product: { enabled: false, label: "Boost" } }).buttons, [{ kind: "store", label: "Store", to: "boost" }]);
  const saved = { ...flyer, enabled: true, version: 4, updatedAt: "2026-12-25", updatedBy: "x" };
  assert.equal(sameContent(contentOf(saved), saved), true);
  assert.equal(sameContent({ ...flyer, headline: "Other" }, saved), false);
});

test("the server has the same limits, picture and shape rule", () => {
  const server = (file: string) => readFileSync(join(import.meta.dirname, "../../backend", file), "utf8");
  const model = server("models/BoostSettings.ts"), service = server("services/boostFlyer.ts");
  assert.ok(model.includes(`FLYER_LIMITS = { headline: ${FLYER_LIMITS.headline}, description: ${FLYER_LIMITS.description}, label: ${FLYER_LIMITS.label} }`));
  assert.ok(service.includes(`DEFAULT_PICTURE = '${DEFAULT_PICTURE}'`));
  assert.ok(service.includes(`MIN_PICTURE = { width: ${MIN_PICTURE.width}, height: ${MIN_PICTURE.height} }`));
  assert.ok(service.includes("WIDE_FROM = 2.2;") && isWide(2.2, 1) && !isWide(2.19, 1));
  assert.equal(sizedImage(DEFAULT_PICTURE, 700), "/content/optimized/boost-flyer-960.webp");
});
