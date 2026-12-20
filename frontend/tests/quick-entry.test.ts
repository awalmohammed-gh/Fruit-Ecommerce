/**
 * Unit tests for Quick Entry (utils/quickTokens.ts and utils/quickEntry.ts), run with node:test.
 *
 * Every reading is written as one line per size: "25kg bag | 450 | 10" is the size, its price and its stock, and "-" is a
 * field left empty. They check the two promises of Quick Entry: what is written clearly is filled in, and what is missing
 * or could mean two things is left empty and asked about, never guessed.
 *
 * quick-entry.data.json holds a part of what GET /api/product-types and GET /api/selling-units answer.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import type { ProductCatalogue } from "../src/utils/productTypes.ts";
import { shownLabel, type SellingUnit } from "../src/utils/optionForm.ts";
import { MAX_QUICK_TEXT, readQuickEntry } from "../src/utils/quickEntry.ts";

const data = JSON.parse(readFileSync(new URL("./quick-entry.data.json", import.meta.url), "utf8")) as ProductCatalogue & { units: SellingUnit[] };
const categories = [...new Set(data.subcategories.map((entry) => entry.category))];
const read = (text: string) => readQuickEntry(text, data, data.units, categories);
/** The sizes as lines, and the questions as one text. */
const seen = (text: string) => {
  const result = read(text), type = data.types.find((entry) => entry.code === result.productType) ?? null;
  return {
    ...result, asked: result.questions.map((question) => question.text).join(" "),
    sizes: result.drafts.map((draft) => [shownLabel(draft, data.units, type) || "-", draft.price || "-", draft.availability === "pre-order" ? "pre-order" : draft.stock || "-"].join(" | ")),
  };
};
const check = (text: string, name: string, type: string, ...sizes: string[]) => {
  const result = seen(text);
  assert.deepEqual([result.name, result.productType, ...result.sizes], [name, type, ...sizes], text);
  return result;
};

test("what is written clearly is filled in, in the ways sellers write it", () => {
  const rice = ["5kg bag | 95 | 30", "25kg bag | 450 | 10"];
  for (const text of [
    "Local rice, 5kg bag GH₵95, 30 bags. 25kg bag GH₵450, 10 bags.",
    "Local rice, 5kg bag GH₵95 with 30 bags available, 25kg bag GH₵450 with 10 bags available.",
    "I am selling local rice in 5kg bags for GH₵95 and 25kg bags for GH₵450. I have 30 bags of 5kg and 10 bags of 25kg.",
  ]) assert.deepEqual(check(text, "Local rice", "rice", ...rice).questions, [], text);
  check("Fresh local rice 25kg bag GH₵450, 10 bags available.", "Local rice", "rice", "25kg bag | 450 | 10");
  check("10 bags of 25kg rice at GH₵450 each", "Rice", "rice", "25kg bag | 450 | 10");
  check("Rice price 95 per 5kg bag stock 30", "Rice", "rice", "5kg bag | 95 | 30");
  check("Gari 1 olonka is GH₵25 and 1 bag is GH₵400. Stock: 20 olonkas and 4 bags", "Gari", "gari", "Olonka | 25 | 20", "Bag | 400 | 4");
  check("Yam GH₵25 a tuber, 60 tubers", "Yam", "yam", "Tuber | 25 | 60");
  check("Mangoes GH₵5 each, 40 left", "Mangoes", "mangoes", "1 mango | 5 | 40");
  check("1. Gari\n2. Olonka 25 cedis\n3. 40 olonkas", "Gari", "gari", "Olonka | 25 | 40");
  assert.deepEqual(check("Name: Local rice\nCategory: Grains\nPrice: 450\nSize: 25kg bag\nStock: 10", "Local rice", "rice", "25kg bag | 450 | 10").questions, []);
});

test("the cedi and the units are understood in their usual spellings", () => {
  for (const price of ["GH₵95", "GHS 95", "GHS95", "₵95", "95 cedis", "gh₵ 95.00"]) assert.equal(read(`Rice 5kg bag ${price}`).drafts[0]!.price.replace(/\.00$/, ""), "95", price);
  for (const size of ["5kg", "5 kg", "5KG", "5 kilos", "5 kilograms"]) assert.deepEqual(seen(`Rice ${size} bag GH₵95`).sizes, ["5kg bag | 95 | -"], size);
  assert.equal(read("Rice 50kg bag GH₵1,250").drafts[0]!.price, "1250");
  check("rice half kilo 10 cedis", "Rice", "rice", "0.5kg | 10 | -");
});

test("packs say what is inside them, and how big each one is", () => {
  check("Mineral water carton of 12 bottles, 500ml each, GHS 30, 40 cartons in stock", "Mineral water", "water", "Carton of 12 × 500ml bottles | 30 | 40");
  check("Tray of 30 eggs GH₵75, 8 trays", "Eggs", "eggs", "Tray of 30 eggs | 75 | 8");
  check("Eggs 1 crate = 12 trays GH₵900", "Eggs", "eggs", "Crate of 12 trays | 900 | -");
  // Forty of what? The seller taps it.
  assert.match(check("Indomie carton of 40 GH₵130 stock 6", "Indomie", "noodles", "Carton of 40 pieces | 130 | 6").asked, /tap what is inside/);
});

test("what is missing stays empty and is marked, and is never turned into a zero", () => {
  const eggs = read("30 eggs per tray for GH₵75.");
  assert.deepEqual([eggs.name, eggs.drafts[0]!.price, eggs.drafts[0]!.stock], ["Eggs", "75", ""]);
  assert.deepEqual(eggs.questions.map((question) => [question.about, question.missing]), [["prices", true]]);
  assert.match(check("Carton of 12 bottles, 500ml each.", "", "", "Carton of 12 × 500ml bottles | - | -").asked, /Write the product's name/);
  const dog = check("Dog food 5kg bag 80 cedis", "Dog food", "", "5kg bag | 80 | -");
  assert.deepEqual([dog.category, /don't know this product/.test(dog.asked)], ["", true]);
});

test("a price or number that could mean two things is asked about", () => {
  const asks = (text: string, question: RegExp, ...sizes: string[]) => { const result = seen(text); assert.deepEqual(result.sizes, sizes, text); assert.match(result.asked, question, text); };
  asks("10 bags of rice 25kg for GH₵450", /one 25kg bag, or for all 10/, "25kg bag | - | -");
  asks("Rice 2 bags GH₵200", /one bag, or for all 2/, "Bag | - | -");
  asks("Rice 5kg and 25kg bags GH₵450", /for the 5kg bag\?.*for the 25kg bag\?/, "5kg bag | - | -", "25kg bag | - | -");
  asks("Rice 5kg bag GH₵95 and 25kg bag GH₵450. I have 10 bags.", /not which size/, "5kg bag | 95 | -", "25kg bag | 450 | -");
  asks("rice 25kg bag GH₵440-450", /didn't know what to do with "GH₵440-450"/, "25kg bag | - | -");
  asks("rice GH₵450,100 bags", /didn't know what to do with/, "Bag | - | -");
  asks("Tray of 30 eggs GH₵75, 200 eggs available", /You have 200/, "Tray of 30 eggs | 75 | -");
  // How many are in the carton is not how many cartons there are.
  asks("Frytol 1L x 12 carton GH₵500", /tap what is inside/, "Carton of 12 × 1L pieces | 500 | -");
  asks("Fresh milk 1L bottle GH₵25 x 12", /didn't know what to do with "12"/, "1L bottle | 25 | -");
  asks("Delivery GH₵20. Beans olonka GH₵40", /didn't know what to do with "GH₵20"/, "Olonka | 40 | -");
});

test("an old price is only an old price when the words say so", () => {
  const was = (text: string) => { const draft = read(text).drafts[0]!; return [draft.price, draft.originalPrice]; };
  assert.deepEqual(was("Tomatoes basket GH₵120 was GH₵150, 8 left"), ["120", "150"]);
  assert.deepEqual(was("Rice from GH₵120 to GH₵95 per 5kg bag"), ["95", "120"]);
});

test("a pre-order keeps its places apart from stock, and its dates are left for the seller", () => {
  const result = check("I will have 50 bags of local rice available next month. Each bag is 25kg and costs GH₵450.", "Local rice", "rice", "25kg bag | 450 | pre-order");
  const { preorder, stock } = result.drafts[0]!;
  assert.deepEqual([preorder.limit, Number(stock)], ["50", 0]);
  assert.ok(!Object.entries(preorder).some(([key, value]) => key !== "limit" && typeof value === "string" && /\d{4}-/.test(value)), "no date is made up");
  assert.match(result.asked, /Choose the day you expect it/);
});

test("only one product is filled in, and claims are left to the seller", () => {
  const two = check("Palm oil 1 litre bottle GHS 35, 20 bottles. Local rice 5kg bag GH₵95", "Palm oil", "palm-oil", "1L bottle | 35 | 20");
  assert.match(two.asked, /also wrote about Rice/);
  assert.match(seen("Organic honey 500ml jar GHS 60 - 25 jars").asked, /Turn on "Certified organic" yourself/);
  // A phone number is neither a price nor stock, and isn't put in the name.
  check("Onions, bag GH₵300, call 0241234567", "Onions", "onions", "Bag | 300 | -");
});

test("a category is only chosen from those the form offers", () => {
  const result = readQuickEntry("Local rice 5kg bag GH₵95", data, data.units, ["vegetables-herbs"]);
  assert.deepEqual([result.name, result.category, result.productType], ["Local rice", "", ""]);
});

test("text that isn't about a product, code, and endless text do no harm", () => {
  for (const text of ["hello", "", "   ", "🍅🍅"]) assert.equal(read(text).found, false, JSON.stringify(text));
  // Code is only ever words: it is never run, and the form shows it as text.
  assert.doesNotThrow(() => read("<script>alert(1)</script> ${process.exit()} rice 5kg GH₵95"));
  assert.equal(read("Constructor toString __proto__ 5kg GH₵95").productType, "");
  for (const part of ["1,", "GH₵1 ", "5kg ", "carton of 12 of 12 ", "a-", "rice 5kg bag GH₵95, 3 bags. "]) {
    const started = performance.now();
    read(part.repeat(MAX_QUICK_TEXT));
    assert.ok(performance.now() - started < 1000, `${part} is read at once`);
  }
});
