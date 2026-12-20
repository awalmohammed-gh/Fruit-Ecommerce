/**
 * Quick Entry, first half: a seller's own words cut into pieces with a meaning ("GH₵95" is money, "25kg" a size, "bags"
 * a package). utils/quickEntry.ts then works out what belongs together.
 *
 * Module: shared pure helpers (no React, no requests). Everything runs in the browser: the text is never sent anywhere,
 * and nothing in it is run. The packages come from the server's list (GET /api/selling-units), not from here.
 * A figure that can be read two ways is "unclear", so it can be shown to the seller and is never guessed.
 */
import type { MeasurementUnit, SizeName } from "../types";
import type { SellingUnit } from "./optionForm.ts";
import { measuredUnits, pluralOf } from "./sellingOptions.ts";

export type TokenKind =
  | "money" | "size" | "number" | "unit" | "sizeName" | "word"
  /** The end of a sentence; a comma, bracket, colon or dash; "x" between numbers. */
  | "stop" | "pause" | "times"
  /** A date or a wait ("in 2 weeks"); a phone number; a range or a figure that can be read two ways. */
  | "date" | "phone" | "unclear";
export interface Token {
  kind: TokenKind;
  /** As typed. */
  text: string;
  /** Lower case, for comparing. */
  low: string;
  value?: number;
  measure?: MeasurementUnit;
  /** The selling unit's code. */
  unit?: string;
  plural?: boolean;
  sizeName?: SizeName;
}

const NUM = String.raw`(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?`;
const CEDI = String.raw`(?:gh\s?[₵¢c]|ghs|₵|¢|gh(?=\s*\d))`;
const SIGN = String.raw`(?:gh\s?[₵¢c]|ghs|₵|¢)(?![\p{L}])`;
const CEDIS = String.raw`(?:(?:ghana\s+)?cedis?(?![\p{L}])|${SIGN})`;
const MEASURE = String.raw`(kilogram(?:me)?s?|kilos?|kgs?|gram(?:me)?s?|gms?|g|millilit(?:re|er)s?|mls?|lit(?:re|er)s?|ltrs?|lts?|l)(?![\p{L}])`;
const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![\p{L}])`;

// Tried in this order at each place in the text. Each is a simple pattern without nested repeats, so no text can make it slow.
const patterns = ([
  ["phone", String.raw`(?:\+?233|0)[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{3,4}(?!\d)`],
  ["date", String.raw`\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTH}(?:,?\s+\d{4}(?!\d))?|${MONTH}\s+\d{1,2}(?:st|nd|rd|th)?(?![\d\p{L}])(?:,?\s+\d{4}(?!\d))?|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}(?!\d)|in\s+(?:\d+|a|two|three|four)\s+(?:day|week|month)s?(?![\p{L}])`],
  // "440-450" and "440 - 450 cedis" are ranges; in "GHS 60 - 25 jars" the dash is a pause.
  ["unclear", String.raw`(?:${CEDI}\s*)?${NUM}(?:[-–]${NUM}|\s*[-–]\s*${NUM}(?=\s*(?:${CEDIS}|${MEASURE}|[^\p{L}\d\s]|$)|\s+(?:per|each|for|a)(?![\p{L}])))(?:\s*(?:${CEDIS}|${MEASURE}))?(?![\p{L}\d])`],
  // "450 GHS 10 bags": the sign may belong to either number. Written against one of them, it is that one's.
  ["unclear", String.raw`${NUM}\s+${SIGN}\s+${NUM}(?![\p{L}\d])`],
  ["half", String.raw`(?:½|1/2|half)(?:\s+an?)?\s*${MEASURE}`],
  ["money", String.raw`${CEDI}\s*(${NUM})`],
  ["money", String.raw`(${NUM})(?:${SIGN}|\s*(?:ghana\s+)?cedis?(?![\p{L}])|\s*${SIGN}(?!\s*\d))`],
  ["size", String.raw`(${NUM})\s*-?\s*${MEASURE}`],
  ["number", String.raw`(${NUM})(?=\s*[x×*]\s*\d|[^\p{L}\d]|$)`],
  ["times", String.raw`[x×*](?=\s*\d)`],
  ["stop", String.raw`[.;!?\n\r]+`],
  ["pause", String.raw`[,:()–—-]`],
  ["word", String.raw`[\p{L}\p{N}]+(?:['’][\p{L}]+)*|[/@&=]`],
] as const).map(([kind, source]) => ({ kind, pattern: new RegExp(source, "iuy") }));

const numberWords: Readonly<Record<string, number>> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 };
const sizeNames: Readonly<Record<string, SizeName>> = { small: "small", medium: "medium", large: "large", big: "large" };
/** Other spellings sellers use, by unit code. */
const spellings: Readonly<Record<string, readonly string[]>> = {
  kilogram: ["kg", "kgs", "kilo", "kilos", "kilogramme"], litre: ["liter", "liters", "ltr"], millilitre: ["milliliter"],
  piece: ["pc", "pcs"], sachet: ["satchet", "satchets"], olonka: ["olonca", "olonga"], dozen: ["dozens"],
};

const numberOf = (text: string) => Number(text.replace(/,/g, ""));
function measureOf(text: string): MeasurementUnit {
  const first = text[0]!.toLowerCase();
  return first === "k" ? "kg" : first === "m" ? "ml" : first === "l" ? "l" : "g";
}

/** Every way to write each selling unit, and its code. One-letter abbreviations are left out: "g" needs its number. */
function unitWords(units: readonly SellingUnit[]) {
  const words = new Map<string, { unit: string; plural: boolean }>();
  for (const { code, name, abbreviation } of units) {
    for (const word of spellings[code] ?? []) words.set(word, { unit: code, plural: word.endsWith("s") });
    if (abbreviation.length > 1) words.set(abbreviation.toLowerCase(), { unit: code, plural: false });
    words.set(pluralOf(name.toLowerCase()), { unit: code, plural: true });
    words.set(name.toLowerCase(), { unit: code, plural: false });
  }
  return words;
}

/** @param phrases product words of several words; one that contains a package's name stays words ("tea bags", "fish fingers"). */
export function tokenise(text: string, units: readonly SellingUnit[], phrases: readonly string[]): Token[] {
  const tokens: Token[] = [];
  const names = unitWords(units);
  for (let at = 0; at < text.length;) {
    let length = 1;
    for (const { kind, pattern } of patterns) {
      pattern.lastIndex = at;
      const match = pattern.exec(text);
      if (!match) continue;
      const found = match[0], low = found.toLowerCase();
      length = found.length;
      const token: Token = { kind: kind === "half" ? "size" : kind, text: found, low };
      if (kind === "half") Object.assign(token, { value: 0.5, measure: measureOf(match[1]!) });
      else if (kind === "money" || kind === "number") token.value = numberOf(match[1]!);
      else if (kind === "size") Object.assign(token, { value: numberOf(match[1]!), measure: measureOf(match[2]!) });
      else if (kind === "word") {
        if (Object.hasOwn(numberWords, low)) Object.assign(token, { kind: "number", value: numberWords[low] });
        else if (Object.hasOwn(sizeNames, low)) Object.assign(token, { kind: "sizeName", sizeName: sizeNames[low] });
        else if (names.has(low)) Object.assign(token, { kind: "unit", ...names.get(low)! });
      }
      tokens.push(token);
      break;
    }
    at += length;
  }
  // "GH₵450,100 bags" may be 450,100 cedis, or 450 cedis and 100 bags.
  tokens.forEach((token, index) => {
    const after = tokens[index + 1];
    if (token.kind === "money" && /\d,\d{3}(?!\d)/.test(token.text) && after?.kind === "unit" && after.plural) token.kind = "unclear";
  });
  keepWords(tokens, phrases.map((phrase) => phrase.split(" ")));
  return tokens;
}

/** Puts back as words what only looks like a package: "fish fingers", and "can" in "I can deliver". */
function keepWords(tokens: Token[], phrases: readonly (readonly string[])[]) {
  const asWord = (token: Token) => { token.kind = "word"; delete token.unit; };
  const says = (index: number, word: string) => tokens[index]?.low === word || tokens[index]?.low === `${word}s`;
  tokens.forEach((token, index) => {
    if (token.kind !== "unit") return;
    if (token.low === "can") {
      const before = tokens[index - 1], after = tokens[index + 1];
      const isPackage = ["size", "number", "sizeName"].includes(before?.kind ?? "") || /^(per|a|each|of|the|one|\/)$/.test(before?.low ?? "") || after?.kind === "money" || after?.low === "of";
      if (!isPackage) return asWord(token);
    }
    for (const phrase of phrases) {
      const start = index - phrase.findIndex((word) => says(index, word));
      if (start <= index && phrase.every((word, offset) => says(start + offset, word))) return phrase.forEach((_word, offset) => asWord(tokens[start + offset]!));
    }
  });
}

/** The units that are a measurement themselves, so "per kilo" is one kilogram. */
export const isMeasured = (code: string) => Object.hasOwn(measuredUnits, code);
