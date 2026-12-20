/**
 * Tests for the selling options helpers: src/utils/sellingOptions.ts (what shoppers and stock lists show) and
 * src/utils/optionForm.ts (the product form's checks and the request it sends), plus the cart lines and limits that
 * depend on the option chosen. Pure functions, no browser.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProductVariant } from "../src/types/index.ts";
import { activeOptions, cartLines, hasChoices, lineKey, listPricePrefix, optionIdentity, optionRows, optionsOf, pricePrefix, startingOption, suggestedLabel, unitText, withOption } from "../src/utils/sellingOptions.ts";
import { blankOption, checkOptions, draftOf, optionInputs, shownLabel, withFreshStock, type OptionDraft } from "../src/utils/optionForm.ts";
import { groupCartItems } from "../src/utils/sellerGroups.ts";
import { maxQuantity } from "../src/utils/orderLimits.ts";

test("basket lines keep only their option's ID, so changing or removing a line names the right option", () => {
  const product = { _id: "p1" };
  const lines = cartLines([
    { product, variant: { _id: "small", label: "70g" }, quantity: 1 },
    { product, variant: { _id: "big", label: "500g" }, quantity: 2 },
    { product: { _id: "p2" }, variant: "only", quantity: 1 },
    { product: { _id: "p3" }, quantity: 1 },
  ]);
  assert.deepEqual(lines.map((line) => line.variant), ["small", "big", "only", undefined]);
  // Two sizes of one product are two lines with different keys.
  assert.deepEqual(lines.map(lineKey), ["p1:small", "p1:big", "p2:only", "p3:p3"]);
});

const units = [
  { code: "bag", name: "Bag", abbreviation: "", category: "packaging" }, { code: "gram", name: "Gram", abbreviation: "g", category: "weight" },
  { code: "kilogram", name: "Kilogram", abbreviation: "kg", category: "weight" }, { code: "olonka", name: "Olonka", abbreviation: "", category: "market" },
  { code: "crate", name: "Crate", abbreviation: "", category: "market" },
];
const bag5: ProductVariant = { _id: "p1", label: "5kg bag", sellingUnit: "bag", packageQuantity: 5, measurementUnit: "kg", price: 60, originalPrice: 60, discount: 0, stock: 0, isActive: true };
const bag25: ProductVariant = { _id: "v2", label: "25kg bag", sellingUnit: "bag", packageQuantity: 25, measurementUnit: "kg", price: 280, originalPrice: 300, discount: 7, stock: 4, isActive: true };
const olonka: ProductVariant = { _id: "v3", label: "Olonka", sellingUnit: "olonka", price: 35, originalPrice: 35, discount: 0, stock: 30, isActive: false };
const rice = { _id: "p1", name: "Rice", unit: "25kg bag", price: 280, originalPrice: 300, discount: 7, stock: 4, variants: [bag5, bag25, olonka] };
const old = { _id: "p9", name: "Cheese", unit: "200g", price: 20, stock: 7 };

test("a product without saved options has the one its own fields describe", () => {
  assert.deepEqual(optionsOf(old), [{ _id: "p9", label: "200g", sellingUnit: "", price: 20, originalPrice: 20, discount: 0, stock: 7, isActive: true }]);
  assert.equal(hasChoices({}), false);
  assert.equal(hasChoices({ optionCount: 3 }), true);
  assert.equal(pricePrefix({ priceVaries: true }), "From ");
  assert.equal(pricePrefix({}), "");
});

test("the product page opens on the option whose price the card showed, and never on one out of stock while another can be bought", () => {
  assert.equal(startingOption([bag5, bag25])?._id, "v2");
  assert.equal(startingOption([bag5, { ...bag25, stock: 0 }])?._id, "p1", "all out of stock: the cheapest");
  assert.equal(startingOption([]), undefined);
  const shown = withOption(rice, bag5);
  assert.deepEqual([shown.price, shown.unit, shown.stock, shown.discount, shown.name], [60, "5kg bag", 0, 0, "Rice"]);
  assert.equal(maxQuantity(withOption(rice, bag25)), 4, "the limit is the option's own stock");
});

test("cart lines are a product and its option; two options of one product are two lines under one seller", () => {
  const seller = { name: "Lake", slug: "lake" };
  const line = (variant?: string) => ({ product: { _id: "p1", seller }, variant, quantity: 1 });
  assert.equal(lineKey(line()), lineKey(line("p1")), "an older line without an option is the product's first");
  assert.notEqual(lineKey(line("p1")), lineKey(line("v2")));
  const [group] = groupCartItems([line("p1"), line("v2")], [{ seller, productIds: ["p1", "p1"], subtotal: 1, deliveryFee: 0, tax: 0, total: 1 }]);
  assert.deepEqual(group!.items.map((item) => item.variant), ["p1", "v2"], "each line shows once");
});

test("stock lists have a row per option on sale, and a filter keeps only the options it matches", () => {
  assert.deepEqual(activeOptions(rice).map((option) => option._id), ["p1", "v2"]);
  assert.deepEqual(optionRows([rice, old]).map((row) => [row.key, row.several]), [["p1:p1", true], ["p1:v2", true], ["p9:p9", false]]);
  assert.deepEqual(optionRows([rice], (option) => option.stock === 0).map((row) => [row.option.label, row.several]), [["5kg bag", true]]);
  assert.deepEqual([unitText(rice), unitText(old), listPricePrefix(rice), listPricePrefix(old)], ["2 options", "200g", "From ", ""]);
});

test("labels and sizes follow the server's rules", () => {
  const unit = (code: string) => units.find((entry) => entry.code === code)!;
  assert.equal(suggestedLabel(unit("gram"), 500), "500g");
  assert.equal(suggestedLabel(unit("bag"), 5, "kg"), "5kg bag");
  assert.equal(suggestedLabel(unit("crate"), 30, "pieces"), "Crate of 30 pieces");
  assert.equal(suggestedLabel(unit("bag"), 20, "kg", true), "Bag (about 20kg)");
  assert.equal(suggestedLabel(unit("olonka")), "Olonka");
  assert.equal(optionIdentity({ sellingUnit: "gram", packageQuantity: 1000, label: "a" }), optionIdentity({ sellingUnit: "kilogram", packageQuantity: 1, label: "b" }));
  assert.notEqual(optionIdentity({ sellingUnit: "bag", packageQuantity: 1, measurementUnit: "kg", label: "a" }), optionIdentity({ sellingUnit: "kilogram", packageQuantity: 1, label: "a" }));
});

const draft = (fields: Partial<OptionDraft>): OptionDraft => ({ ...blankOption("new-1"), sellingUnit: "bag", packageQuantity: "5", measurementUnit: "kg", price: "60", stock: "3", ...fields });

test("a new option is sent in full, with the suggested label left to the server", () => {
  assert.equal(shownLabel(draft({}), units), "5kg bag");
  assert.deepEqual(optionInputs([draft({ originalPrice: "70", sku: " R-5 " })], units),
    [{ label: "", sellingUnit: "bag", packageQuantity: 5, measurementUnit: "kg", approximate: false, sku: "R-5", price: 60, originalPrice: 70, stock: 3, isActive: true }]);
  assert.equal(optionInputs([draft({ sellingUnit: "gram", packageQuantity: "500", measurementUnit: "" })], units)[0]!.measurementUnit, "g", "a measured unit brings its own measurement");
});

test("only what changed is sent for a saved option; stock goes with the figure the form was opened with", () => {
  const drafts = [draftOf(bag5, units), draftOf(bag25, units)];
  assert.deepEqual(optionInputs(drafts, units), [], "nothing changed, nothing sent");
  assert.deepEqual(optionInputs([drafts[0]!, { ...drafts[1]!, price: "290" }], units), [{ _id: "v2", price: 290 }], "an unchanged stock is never sent");
  assert.deepEqual(optionInputs([{ ...drafts[0]!, stock: "12" }], units), [{ _id: "p1", stock: 12, expectedStock: 0 }]);
  assert.deepEqual(optionInputs([{ ...drafts[1]!, originalPrice: "" }], units), [{ _id: "v2", originalPrice: null }], "the sale ends");
  assert.deepEqual(optionInputs([{ ...drafts[1]!, isActive: false }], units), [{ _id: "v2", isActive: false }]);
  const resized = optionInputs([{ ...drafts[0]!, packageQuantity: "10" }], units)[0]!;
  assert.deepEqual([resized.label, resized.packageQuantity, resized.stock], ["", 10, undefined], "a suggested label follows the new size");
});

test("stock that changed on the server becomes the new starting point without losing what was typed", () => {
  const [untouched, typed] = withFreshStock([draftOf(bag25, units), { ...draftOf(bag5, units), stock: "9" }], [{ ...bag25, stock: 2 }, { ...bag5, stock: 1 }]);
  assert.deepEqual([untouched!.stock, untouched!.saved!.stock], ["2", 2]);
  assert.deepEqual([typed!.stock, typed!.saved!.stock], ["9", 1]);
  assert.deepEqual(optionInputs([typed!], units), [{ _id: "p1", stock: 9, expectedStock: 1 }]);
});

test("the form points out missing units, sizes, prices, repeats and reused SKUs", () => {
  const check = (...drafts: OptionDraft[]) => checkOptions(drafts.map((entry, index) => ({ ...entry, key: String(index) })), units);
  assert.deepEqual(check(draft({})), { errors: {} });
  assert.ok(check(draft({ sellingUnit: "" })).errors[0]!.sellingUnit);
  assert.ok(check(draft({ sellingUnit: "gram", packageQuantity: "", measurementUnit: "" })).errors[0]!.packageQuantity);
  assert.ok(check(draft({ measurementUnit: "" })).errors[0]!.measurementUnit);
  assert.ok(check(draft({ packageQuantity: "", measurementUnit: "kg" })).errors[0]!.packageQuantity);
  assert.ok(check(draft({ packageQuantity: "2.5", measurementUnit: "pieces" })).errors[0]!.packageQuantity);
  assert.ok(check(draft({ price: "0" })).errors[0]!.price);
  assert.ok(check(draft({ originalPrice: "50" })).errors[0]!.originalPrice);
  assert.ok(check(draft({ stock: "1.5" })).errors[0]!.stock);
  assert.ok(check(draft({}), draft({ packageQuantity: "5000", measurementUnit: "g" })).errors[1]!.label, "5000g is the same bag as 5kg");
  assert.ok(check(draft({ sku: "a" }), draft({ packageQuantity: "10", sku: "A" })).errors[1]!.sku);
  assert.ok(check(draft({ isActive: false })).general);
});

test("a product from before selling options only needs a unit once its options are edited", () => {
  const cup = draftOf(optionsOf({ ...old, unit: "Cup" })[0]!, units);
  assert.deepEqual(checkOptions([cup], units), { errors: {} });
  assert.deepEqual(optionInputs([{ ...cup, stock: "5" }], units), [{ _id: "p9", stock: 5, expectedStock: 7 }]);
  assert.ok(checkOptions([cup, draft({})], units).errors[cup.key]!.sellingUnit, "a second option needs the first one's unit");
});
