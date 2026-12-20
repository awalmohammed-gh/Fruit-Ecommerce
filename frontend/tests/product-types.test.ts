/**
 * Tests for product types in the browser: src/utils/productTypes.ts (recognising a product, what suits it) and the parts of
 * src/utils/optionForm.ts and sellingOptions.ts that follow a type (packs, size names, labels, what is checked and sent).
 * Pure functions, no browser. The same rules on the server are tested in backend/tests/product-types.test.ts.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProductVariant } from "../src/types/index.ts";
import { categoryOf, hasTypes, misfit, recognise, suggestedType, type ProductCatalogue, type ProductType } from "../src/utils/productTypes.ts";
import { amountChoices, countChoices, usualMeasure } from "../src/utils/packageSizes.ts";
import { blankOption, checkOptions, draftOf, optionInputs, presetFields, presetOf, shownLabel, typeProblem, unitFields, type OptionDraft } from "../src/utils/optionForm.ts";
import { optionIdentity, suggestedLabel } from "../src/utils/sellingOptions.ts";

const units = [
  { code: "kilogram", name: "Kilogram", abbreviation: "kg", category: "weight" }, { code: "litre", name: "Litre", abbreviation: "L", category: "volume" },
  { code: "piece", name: "Piece", abbreviation: "pc", category: "individual" }, { code: "tuber", name: "Tuber", abbreviation: "", category: "individual" },
  { code: "bag", name: "Bag", abbreviation: "", category: "packaging" }, { code: "bottle", name: "Bottle", abbreviation: "", category: "packaging" }, { code: "carton", name: "Carton", abbreviation: "", category: "packaging" },
  { code: "basket", name: "Basket", abbreviation: "", category: "market" }, { code: "cup", name: "Cup", abbreviation: "", category: "market" }, { code: "tray", name: "Tray", abbreviation: "", category: "grouped" }, { code: "dozen", name: "Dozen", abbreviation: "", category: "grouped" },
];
const type = (code: string, name: string, subcategory: string, fields: Partial<ProductType>): ProductType => ({ code, name, subcategory, units: [], sizes: ["weight"], item: "piece", words: [], presets: [], ...fields });
const rice = type("rice", "Rice", "rice-grains", { units: ["kilogram", "bag"], item: "bag", words: ["rice"] });
const flour = type("flour", "Flour", "flours", { words: ["flour", "rice flour"] });
const eggs = type("eggs", "Eggs", "dairy-eggs", { units: ["piece", "tray"], sizes: ["count"], item: "egg", words: ["egg"], presets: [{ sellingUnit: "tray", itemCount: 30, itemUnit: "egg" }] });
const milk = type("milk", "Liquid milk", "dairy-eggs", { sizes: ["volume"], item: "bottle", words: ["milk"] });
const chocolate = type("chocolate", "Chocolates", "sweets", { sizes: ["weight", "count"], words: ["chocolate"] });
const water = type("water", "Water", "water-beverages", { sizes: ["volume", "count"], item: "bottle", words: ["water", "mineral water"] });
const berries = type("berries", "Berries", "fruits", { sizes: ["weight"], words: ["berry"] });
const tomatoes = type("tomatoes", "Tomatoes", "vegetables", { words: ["tomato"] });
const types = [rice, flour, eggs, milk, chocolate, water, berries, tomatoes];
const draft = (fields: Partial<OptionDraft>): OptionDraft => ({ ...blankOption("new-1"), price: "60", stock: "3", ...fields });
const chosen = (entry: ProductType) => ({ type: entry, changed: true });

test("a type is suggested when none is chosen, or when the name speaks of another one", () => {
  const something = type("rice-grains-other", "Something else", "rice-grains", {});
  const suggested = (name: string, chosen: string) => suggestedType(name, chosen, [...types, something])?.code ?? null;
  assert.equal(suggested("Fresh tomatoes", ""), "tomatoes");
  assert.equal(suggested("Fresh tomatoes", "rice"), "tomatoes", "listed as rice by mistake");
  assert.equal(suggested("Fresh tomatoes", "tomatoes"), null);
  assert.equal(suggested("Rice flour", "rice"), null, "the name does speak of rice");
  assert.equal(suggested("Fresh tomatoes", "rice-grains-other"), null, "chosen on purpose");
  assert.equal(suggested("Fresh tomatoes", "switched-off"), null, "a type that is no longer offered is left alone");
  assert.equal(suggested("Golden harvest", "rice"), null);
});

test("a product is recognised by whole words; more words win, then the last one", () => {
  const found = (name: string) => recognise(name, types)?.code ?? null;
  assert.equal(found("Local RICE 5kg"), "rice");
  assert.equal(found("Rice flour"), "flour");
  assert.equal(found("Milk chocolate"), "chocolate");
  assert.equal(found("Chocolate milk"), "milk");
  assert.equal(found("Farm eggs (tray)"), "eggs");
  assert.equal(found("Fresh tomatoes"), "tomatoes");
  assert.equal(found("Mixed berries"), "berries");
  assert.equal(found("Voltic Mineral Water 500ml"), "water");
  for (const unknown of ["", "   ", "5kg", "Eggplant", "Price", "Watermelon"]) assert.equal(found(unknown), null, unknown);
});

test("what suits a product: kinds of size are rules, with the reason in words", () => {
  const why = (option: Parameters<typeof misfit>[0], entry: ProductType) => misfit(option, entry, units);
  assert.equal(why({ sellingUnit: "litre" }, eggs), '"Eggs" is sold by number of pieces. Choose another selling unit than litre.');
  assert.match(why({ sellingUnit: "dozen" }, rice)!, /sold by weight/);
  assert.match(why({ sellingUnit: "bag", packageQuantity: 1, measurementUnit: "l" }, rice)!, /measured in/);
  assert.match(why({ sellingUnit: "carton", itemCount: 10, itemUnit: "piece" }, rice)!, /such as bags or packs/);
  assert.match(why({ sellingUnit: "carton", itemCount: 10, itemUnit: "bag" }, rice)!, /size of each bag/);
  assert.equal(why({ sellingUnit: "carton", itemCount: 10, itemUnit: "bag", packageQuantity: 1, measurementUnit: "kg" }, rice), null);
  assert.equal(why({ sellingUnit: "basket" }, rice), null, "not recommended, and still allowed");
});

test("labels and identities of packs and size names", () => {
  const unit = (code: string) => units.find((entry) => entry.code === code)!;
  assert.equal(suggestedLabel(unit("carton"), 500, "ml", false, { itemCount: 12, itemName: "bottle" }), "Carton of 12 × 500ml bottles");
  assert.equal(suggestedLabel(unit("tray"), null, null, false, { itemCount: 30, itemName: "egg" }), "Tray of 30 eggs");
  assert.equal(suggestedLabel(unit("basket"), 20, "kg", true, { sizeName: "large" }), "Large basket (about 20kg)");
  assert.equal(suggestedLabel(unit("piece"), 6, "pieces", false, { noun: "egg" }), "6 eggs");
  const carton = { sellingUnit: "carton", packageQuantity: 500, measurementUnit: "ml" as const, itemUnit: "bottle", label: "" };
  assert.notEqual(optionIdentity({ ...carton, itemCount: 12 }), optionIdentity({ ...carton, itemCount: 24 }));
});

test("choosing a unit brings the usual way to give its size, and keeps a size already typed", () => {
  const after = (code: string, entry: ProductType | null, from: Partial<OptionDraft> = {}) => { const start = draft(from); return { ...start, ...unitFields(start, code, units, entry) }; };
  assert.deepEqual([after("bag", rice).pack, after("tray", eggs).pack, after("tray", eggs).itemUnit, after("tuber", null).pack, after("cup", rice).pack, after("basket", rice).pack], ["amount", "items", "egg", "none", "none", "amount"]);
  assert.deepEqual([after("kilogram", rice).measurementUnit, after("bag", rice, { sellingUnit: "kilogram", packageQuantity: "500", measurementUnit: "kg" }).packageQuantity], ["kg", ""]);
  const typed = after("basket", rice, { sellingUnit: "bag", packageQuantity: "25", measurementUnit: "kg" });
  assert.deepEqual([typed.pack, typed.packageQuantity, typed.measurementUnit], ["amount", "25", "kg"]);
});

test("sizes to choose from: the product's usual ones first, then round ones, each once", () => {
  const own: ProductType = { ...rice, presets: [{ sellingUnit: "bag", packageQuantity: 25, measurementUnit: "kg" }, { sellingUnit: "bag", packageQuantity: 4.5, measurementUnit: "kg" }, { sellingUnit: "sack", packageQuantity: 25, measurementUnit: "kg" }, { sellingUnit: "carton", itemCount: 7, itemUnit: "bag", packageQuantity: 9, measurementUnit: "kg" }] };
  const { usual, others } = amountChoices(own, "kg", "bag");
  assert.deepEqual(usual, [4.5, 9, 25], "a bag by itself, and a bag in a carton");
  assert.ok(others.includes(5) && !others.includes(25));
  assert.deepEqual([amountChoices(own, "kg", "sack").usual, amountChoices(own, "kg", "basket").usual, amountChoices(own, "g", "bag").usual], [[25], [], []], "usual only for that package and measurement");
  assert.deepEqual([countChoices(own, "carton").usual, countChoices(own, "crate").usual, countChoices(null, "carton").usual, amountChoices(null, "ml", "bottle").usual], [[7], [], [], []]);
  assert.ok(countChoices(null, "crate").others.every((count) => count >= 2), "a pack holds at least two");
});

test("choosing a package also chooses what it is usually measured in", () => {
  const measured = (entry: ProductType | null, code: string, presets: ProductType["presets"] = []) => usualMeasure(entry && { ...entry, presets }, code);
  assert.deepEqual([measured(rice, "bag"), measured(rice, "sachet"), measured(water, "bottle"), measured(water, "container")], ["kg", "g", "ml", "l"]);
  assert.deepEqual([measured(eggs, "tray"), measured(null, "bag")], ["", ""], "nothing to measure, or nothing known");
  assert.equal(measured(rice, "bag", [{ sellingUnit: "bag", packageQuantity: 500, measurementUnit: "g" }]), "g", "the type's own example decides");
  assert.equal(measured({ ...water, sizes: ["weight", "volume"] }, "container", [{ sellingUnit: "bottle", packageQuantity: 500, measurementUnit: "ml" }]), "l", "a liquid, though weights are accepted too");
  const way = (entry: ProductType, code: string, presets: ProductType["presets"] = []) => { const { pack } = { ...blankOption("new-1"), ...unitFields(blankOption("new-1"), code, units, { ...entry, presets }) }; return pack; };
  assert.deepEqual([way(water, "carton"), way(rice, "carton"), way(rice, "bag", [{ sellingUnit: "bag", sizeName: "small" }]), way(rice, "basket", [{ sellingUnit: "basket" }])], ["items", "amount", "named", "amount"], "a basket still needs its size");
  const sachets: ProductType = { ...water, presets: [{ sellingUnit: "bag", itemCount: 30, itemUnit: "sachet" }] };
  const carton = { ...blankOption("new-1"), ...unitFields(blankOption("new-1"), "carton", units, sachets) };
  assert.deepEqual([carton.itemUnit, unitFields(carton, "bag", units, sachets).itemUnit], ["bottle", "sachet"], "what is inside follows the package");
  assert.equal(unitFields({ ...carton, itemCount: "12" }, "bag", units, sachets).itemUnit, undefined, "but not once a number was chosen");
  const start = blankOption("new-1"), bag = { ...start, ...unitFields(start, "bag", units, rice) };
  assert.deepEqual([bag.pack, bag.measurementUnit, bag.packageQuantity], ["amount", "kg", ""]);
});

test("a package's size may be left out where it is optional, and not where it decides what is bought", () => {
  const found = (entry: ProductType, fields: Partial<OptionDraft>) => Object.keys(checkOptions([draft(fields)], units, chosen(entry)).errors["new-1"] ?? {});
  assert.deepEqual(found(water, { sellingUnit: "bottle", measurementUnit: "ml" }), []);
  assert.deepEqual(found(rice, { sellingUnit: "bag", measurementUnit: "kg" }), ["packageQuantity"]);
  assert.deepEqual(found(water, { sellingUnit: "carton", pack: "items", itemCount: "12", itemUnit: "bottle", measurementUnit: "ml" }), ["packageQuantity"]);
  assert.equal(optionInputs([draft({ sellingUnit: "bottle", measurementUnit: "ml" })], units, water)[0]!.measurementUnit, null, "no measurement without a size");
});

test("a usual size fills in an option, reads as it will be sold, and turns back into the same usual size", () => {
  const tray = draft(presetFields(eggs.presets[0]!));
  assert.equal(shownLabel(tray, units, eggs), "Tray of 30 eggs");
  assert.deepEqual(presetOf(tray), eggs.presets[0]);
  assert.deepEqual(optionInputs([tray], units, eggs), [{ label: "", sellingUnit: "tray", packageQuantity: null, measurementUnit: null, approximate: false, sku: null, itemCount: 30, itemUnit: "egg", price: 60, originalPrice: null, stock: 3, isActive: true }]);
  const small = draft({ sellingUnit: "basket", pack: "named", sizeName: "small" });
  assert.equal(shownLabel(small, units, rice), "Small basket");
  assert.equal(optionInputs([small], units, rice)[0]!.sizeName, "small");
});

test("what was typed for another way to give a size is kept, and never checked or sent", () => {
  const left = draft({ sellingUnit: "bag", pack: "named", sizeName: "large", itemCount: "12", itemUnit: "bottle" });
  const [sent] = optionInputs([left], units, rice);
  assert.deepEqual([sent!.itemCount, sent!.itemUnit, sent!.sizeName], [undefined, undefined, "large"]);
  assert.deepEqual(checkOptions([left], units, chosen(rice)), { errors: {} });
});

test("the form checks packs, containers without a standard size, and what doesn't suit the product", () => {
  const errors = (entry: ProductType | null, fields: Partial<OptionDraft>) => checkOptions([draft(fields)], units, entry ? chosen(entry) : undefined).errors["new-1"] ?? {};
  const keys = (entry: ProductType | null, fields: Partial<OptionDraft>) => Object.keys(errors(entry, fields)).sort();
  assert.deepEqual(keys(water, { sellingUnit: "carton", pack: "items", itemCount: "12", itemUnit: "bottle", packageQuantity: "500", measurementUnit: "ml" }), []);
  assert.deepEqual(keys(water, { sellingUnit: "carton", pack: "items" }), ["itemCount", "itemUnit"]);
  for (const count of ["1", "2.5", "10001"]) assert.deepEqual(keys(water, { sellingUnit: "carton", pack: "items", itemCount: count, itemUnit: "bottle" }), ["itemCount"], count);
  assert.deepEqual(keys(rice, { sellingUnit: "basket" }), ["packageQuantity"], "a basket can be any size");
  assert.deepEqual(keys(rice, { sellingUnit: "basket", pack: "none" }), ["pack"]);
  assert.deepEqual(keys(null, { sellingUnit: "basket" }), [], "a product without a type works as before");
  assert.deepEqual(keys(rice, { sellingUnit: "basket", pack: "named" }), ["sizeName"]);
  assert.deepEqual(keys(eggs, { sellingUnit: "litre", packageQuantity: "1" }), ["fit"]);
  assert.deepEqual(keys(eggs, { sellingUnit: "litre", packageQuantity: "1", isActive: false }).includes("fit"), false, "an option that is off isn't held to it");
});

const bag5: ProductVariant = { _id: "p1", label: "5kg bag", sellingUnit: "bag", packageQuantity: 5, measurementUnit: "kg", price: 60, originalPrice: 60, discount: 0, stock: 4, isActive: true };
const basket: ProductVariant = { _id: "v2", label: "Basket", sellingUnit: "basket", price: 60, originalPrice: 60, discount: 0, stock: 4, isActive: true };
const pieces: ProductVariant = { _id: "v3", label: "6 pieces", sellingUnit: "piece", packageQuantity: 6, measurementUnit: "pieces", price: 10, originalPrice: 10, discount: 0, stock: 4, isActive: true };

test("a saved option keeps its wording and can be repriced, whatever its type now says", () => {
  const unchanged = { type: rice, changed: false };
  const old = { ...draftOf(basket, units, rice), price: "65" };
  assert.deepEqual(checkOptions([old], units, unchanged), { errors: {} });
  assert.deepEqual(optionInputs([old], units, rice), [{ _id: "v2", price: 65 }]);
  assert.equal(typeProblem({ ...draftOf(pieces, units, rice) }, units, unchanged), undefined);
  assert.match(typeProblem({ ...draftOf(pieces, units, rice) }, units, chosen(rice))!, /sold by weight/, "after the type changed, every option on sale must suit it");
  // "6 pieces" doesn't turn into "6 eggs" just because the type is now known: shoppers' wording only changes with the size.
  const six = draftOf(pieces, units, eggs);
  assert.equal(shownLabel(six, units, eggs), "6 pieces");
  assert.deepEqual(optionInputs([six], units, eggs), []);
  assert.equal(shownLabel({ ...draftOf({ ...pieces, label: "6 eggs" }, units, eggs), packageQuantity: "12" }, units, eggs), "12 eggs");
});

test("turning an amount into a pack sends the new fields, and turning it back clears them", () => {
  const packed = { ...draftOf(bag5, units, rice), pack: "items" as const, itemCount: "10", itemUnit: "bag", packageQuantity: "1", sellingUnit: "carton" };
  const [sent] = optionInputs([packed], units, rice);
  assert.deepEqual([sent!.label, sent!.itemCount, sent!.itemUnit, sent!.packageQuantity, sent!.price], ["", 10, "bag", 1, undefined]);
  const saved: ProductVariant = { ...bag5, label: "Carton of 10 × 1kg bags", sellingUnit: "carton", packageQuantity: 1, itemCount: 10, itemUnit: "bag" };
  const [back] = optionInputs([{ ...draftOf(saved, units, rice), pack: "amount", packageQuantity: "10" }], units, rice);
  assert.deepEqual([back!.itemCount, back!.itemUnit, back!.packageQuantity], [null, null, 10]);
});

test("emptying a typed name goes back to the suggestion, and that is saved", () => {
  const named = draftOf({ ...bag5, label: "Family bag" }, units, rice);
  assert.equal(named.labelEdited, true);
  const cleared = { ...named, label: "", labelEdited: false };
  assert.equal(shownLabel(cleared, units, rice), "5kg bag");
  assert.equal(optionInputs([cleared], units, rice)[0]!.label, "5kg bag");
});

test("a category has types only through its subcategories", () => {
  const catalogue: ProductCatalogue = { subcategories: [{ code: "rice-grains", name: "Rice & Grains", category: "grains" }], types };
  assert.deepEqual([hasTypes(catalogue, "grains"), hasTypes(catalogue, "hampers"), categoryOf(catalogue, rice), categoryOf(catalogue, eggs)], [true, false, "grains", undefined]);
});
