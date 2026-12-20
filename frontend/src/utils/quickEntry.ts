/**
 * Quick Entry: what a seller wrote about a product ("Local rice, 5kg bag GH₵95, 30 bags"), read into the product form.
 *
 * Purpose: saves tapping through every size. The result only fills in the form; the seller checks it, and the normal save
 * and its server checks are the same as for a product entered by hand.
 * Module: shared pure helpers (no React, no requests). Used by components/admin/QuickEntry.tsx. The words are cut up by
 * utils/quickTokens.ts. Product types and packages come from the lists the form has already loaded, so reading costs the
 * server nothing.
 *
 * The rule everywhere: only what was written. A price, stock, size or date that is missing stays empty, and one that can
 * be read two ways stays empty too and is asked about ("questions"). "10 bags for GH₵450" may be the price of one bag or
 * of all ten, so nobody decides it but the seller.
 *
 * How it reads:
 * 1. readEvents finds packages ("25kg bag", "tray of 30 eggs"), amounts of money and stock, in order.
 * 2. settle puts them together: a price belongs to the package just mentioned, or the one it names ("GH₵95 a bag").
 * 3. readName takes the product from the words left over, using the product types' own words.
 */
import type { MeasurementUnit, SizeName } from "../types";
import { blankOption, unitFields, type OptionDraft, type SellingUnit } from "./optionForm.ts";
import { bestMatch, categoryOf, type ProductCatalogue, type ProductType } from "./productTypes.ts";
import { isMeasured, tokenise, type Token } from "./quickTokens.ts";
import { MAX_ITEMS, MAX_OPTIONS, measuredUnits, pluralOf, sizeText } from "./sellingOptions.ts";

export const MAX_QUICK_TEXT = 1000;

/** Something the seller has to answer, and the part of the form it is in. */
export interface Question {
  about: "product" | "prices"; text: string;
  /** Only says that a field is still empty, which the form shows at the field itself. */
  missing?: boolean;
  /** Answered as soon as a category is chosen. */
  needsCategory?: boolean;
}
export interface QuickResult {
  name: string;
  /** The main category's slug, or "". */
  category: string;
  productType: string;
  drafts: OptionDraft[];
  questions: Question[];
  /** Whether anything useful was found. */
  found: boolean;
}

interface Pack {
  unit: string; quantity?: number; measure?: MeasurementUnit; approximate?: boolean;
  items?: number;
  /** A selling unit's code, or the word that followed the number ("eggs"). */
  item?: string;
  sizeName?: SizeName;
}
interface Place { start: number; end: number; sentence: number }
/** holds: the package was said to hold these units, but not how many. sizeOnly: "25kg" without a package. times: "12 x 500ml". */
type PackEvent = Place & { kind: "pack"; pack: Pack; count?: number; times?: boolean; sizeOnly?: boolean; holds?: string };
/** old: the price before a reduction. next: it belongs to the package after it ("GH₵95 a bag"). each: the price of one. */
type MoneyEvent = Place & { kind: "money"; value: number; old: boolean; next: boolean; each: boolean };
type StockEvent = Place & { kind: "stock"; count: number; noun: boolean };
type Event = PackEvent | MoneyEvent | StockEvent;
/** One way the product is sold, while it is being put together. reserve: how many are still to come. */
interface Option {
  pack: Pack | null; price?: number; was?: number; stock?: number; reserve?: number;
  asks: string[]; sentence: number; askedPrice?: boolean; askedStock?: boolean;
  /** Where it was last counted ("10 bags"), and whether that is certainly stock ("I have 10 bags"). */
  counted?: PackEvent; sure?: boolean;
}

const words = (list: string) => new Set(list.split(/\s+/));
/** Words that are never part of a product's name; they also end it. */
const filler = words(`i im we am are is was were be been have has had having got get sell sells selling sold offer offers offering available availability now today currently stock
  left remaining remain price prices priced cost costs costing going each every per a an the my our your you us this that these those they them it its as well also only just please
  contact call whatsapp order orders buy delivery deliver transport shipping dispatch can will would next week month year coming soon of for from in with at by to on and or plus both
  about around approximately approx hi hello good morning afternoon evening dear customer customers everyone all more some any size sizes sized different come comes respectively negotiable
  wholesale retail before usual usually normal normally original originally old formerly instead reduced discount product name quantity qty weigh weighs weighing contain contains containing
  hold holds holding cedi cedis preorder pre expected expecting arrive arrives arriving ready if but so then while want need who what inside including apiece one tomorrow unit category / @ & =`);
/** Praise in front of a name, not the product: "Fresh local rice" is Local rice. Kept when the type itself says it (fresh milk). */
const praise = words("fresh quality best nice new affordable cheap very sweet pure big small large medium");
/** Words that lead from a package to its size or contents. */
const links = words("= of is weigh weighs weighing contain contains containing hold holds holding has are");
const eachWords = words("each per every apiece");
const oneWords = words("a an each every one the per / for");
const oldPrice = words("was before usual usually normal normally original originally old formerly instead");
const inStock = words("available left remaining stock");
const deliveryWords = words("delivery transport shipping dispatch");

const singular = (word: string) => word.replace(/ies$/, "y").replace(/(x|s|z|ch|sh|o)es$/, "$1").replace(/([^s])s$/, "$1");
const money = (value: number) => `GH₵${value.toLocaleString("en-GH", { maximumFractionDigits: 2 })}`;

/** A package in words, for the questions: "25kg bag", "carton of 12". */
function packName(pack: Pack | null, units: readonly SellingUnit[]) {
  if (!pack) return "product";
  const unit = (units.find((entry) => entry.code === pack.unit)?.name ?? pack.unit).toLowerCase();
  if (isMeasured(pack.unit)) return pack.quantity ? sizeText(pack.quantity, measuredUnits[pack.unit]!) : unit;
  if (pack.items) return `${unit} of ${pack.items}`;
  if (pack.sizeName) return `${pack.sizeName} ${unit}`;
  return pack.quantity && pack.measure ? `${sizeText(pack.quantity, pack.measure)} ${unit}` : unit;
}

/** Step 1: the packages, prices and stock in the text. `used` collects the pieces that were understood. */
function readEvents(tokens: readonly Token[], used: Set<number>): Event[] {
  const events: Event[] = [];
  let sentence = 0;
  const low = (index: number) => tokens[index]?.low ?? "";
  const kind = (index: number) => tokens[index]?.kind;
  /** Records an event and marks its pieces. @returns where to go on reading. */
  const add = <T extends Event>(event: Omit<T, "sentence">) => {
    for (let index = event.start; index < event.end; index += 1) used.add(index);
    events.push({ ...event, sentence } as unknown as T);
    return event.end;
  };
  /** The place after words like "a", "each" and "per". */
  const pastOnes = (index: number) => { while (oneWords.has(low(index))) index += 1; return index; };
  const isAbout = (index: number) => /^(about|around|approximately|approx)$/.test(low(index));
  const sizeFrom = (token: Token) => ({ quantity: token.value!, measure: token.measure! });
  const measuredCode = (measure: MeasurementUnit) => Object.keys(measuredUnits).find((code) => measuredUnits[code] === measure)!;

  /** ", 500ml each" or "of 500ml" after the items of a pack: the size of one of them. @returns the place after it. */
  const sizeOfEach = (from: number, pack: Pack): number | null => {
    let at = from, linked = false;
    while (links.has(low(at)) || kind(at) === "pause" || eachWords.has(low(at))) { linked ||= kind(at) !== "pause"; at += 1; }
    if (kind(at) !== "size" || !(linked || at === from || eachWords.has(low(at + 1)))) return null;
    Object.assign(pack, sizeFrom(tokens[at]!));
    const end = eachWords.has(low(at + 1)) ? at + 2 : at + 1;
    return kind(end) === "unit" && tokens[end]!.unit === pack.item ? end + 1 : end;
  };

  /** The package named at `index`, with what follows it: "bag of 5kg", "tray of 30 eggs", "basket small". */
  const packAt = (index: number): { pack: Pack; end: number; holds?: string } => {
    const unit = tokens[index]!.unit!;
    const pack: Pack = { unit };
    if (isMeasured(unit)) return { pack: tokens[index]!.plural ? pack : { ...pack, quantity: 1, measure: measuredUnits[unit]! }, end: index + 1 };
    let at = index + 1, linked = false;
    while (links.has(low(at)) || (kind(at) === "pause" && tokens[at]!.text !== "," && tokens[at]!.text !== ")")) { linked ||= links.has(low(at)); at += 1; }
    const approximate = isAbout(at);
    if (approximate) at += 1;
    const next = tokens[at];
    if (next?.kind === "size") {
      // "Carton of 500ml bottles": the size is the bottle's, and how many there are isn't said.
      if (linked && kind(at + 1) === "unit" && tokens[at + 1]!.unit !== unit) return { pack, end: at + 2, holds: tokens[at + 1]!.unit! };
      return { pack: { ...pack, ...sizeFrom(next), ...(approximate && { approximate }) }, end: at + 1 };
    }
    if (next?.kind === "number" && linked) {
      let end = at + 1;
      // "Olonka is 25" may be its price, and "a bag = 30 bags" makes no sense: only "of" and "holds" need no word after the number.
      const told = tokens.slice(index + 1, at).some((token) => /^(of|contain|contains|containing|hold|holds|holding)$/.test(token.low));
      const named = kind(end) === "unit" ? tokens[end]!.unit !== unit : kind(end) === "size" || kind(end) === "times" || (kind(end) === "word" && !filler.has(low(end)));
      if (!named && !(told && kind(end) !== "unit")) return { pack, end: index + 1 };
      pack.items = next.value!;
      if (kind(end) === "times") end += 1;
      if (kind(end) === "size") { Object.assign(pack, sizeFrom(tokens[end]!)); end += 1; }
      if (kind(end) === "unit") {
        pack.item = tokens[end]!.unit!;
        end += 1;
        return { pack, end: pack.quantity ? end : sizeOfEach(end, pack) ?? end };
      }
      // The thing itself ("30 eggs"): the last word before the next piece. It stays free for the product's name.
      let last = end;
      while (kind(last) === "word" && !filler.has(low(last)) && last < end + 3) last += 1;
      if (last > end) pack.item = low(last - 1);
      return { pack, end };
    }
    if (next?.kind === "sizeName" && (kind(at + 1) !== "word" || filler.has(low(at + 1)))) return { pack: { ...pack, sizeName: next.sizeName! }, end: at + 1 };
    return { pack, end: index + 1 };
  };

  /** The words just before `index`, nearest first, up to the last price, size or pause. */
  const wordsBefore = (index: number, most = 4) => {
    const found: string[] = [];
    for (let at = index - 1; at >= 0 && kind(at) === "word" && found.length < most; at -= 1) found.push(low(at));
    return found;
  };
  /** A number without "GH₵" that can only be a price: "price 95", "costs 95", "at 95", "for 95 each". */
  const isBarePrice = (index: number) => {
    const before = wordsBefore(index, 3).filter((word) => word !== "is");
    const ends = !tokens[index + 1] || kind(index + 1) === "stop" || kind(index + 1) === "pause" || oneWords.has(low(index + 1)) || low(index + 1) === "and";
    if (kind(index - 1) === "pause" && tokens[index - 1]!.text === ":" && low(index - 2) === "price") return true;
    if (before[0] === "@" || (before[0] === "=" && ends) || /^(price|cost|costs|costing)$/.test(before[0] ?? "")) return true;
    return (before[0] === "at" || before[0] === "for") && ends;
  };
  const opensPack = (index: number) => ["unit", "size", "sizeName"].includes(kind(index) ?? "");

  for (let index = 0; index < tokens.length;) {
    const token = tokens[index]!;
    if (token.kind === "stop") { sentence += 1; index += 1; continue; }

    if (token.kind === "money" || (token.kind === "number" && !opensPack(index + 1) && isBarePrice(index))) {
      const before = wordsBefore(index);
      // What delivery costs is GreenFarm's to set, and isn't the product's price.
      if (before.some((word) => deliveryWords.has(word))) { index += 1; continue; }
      const reduced = before[0] === "from" && /^(to|now)$/.test(low(index + 1)) && kind(index + 2) === "money";
      const after = pastOnes(index + 1);
      index = add<MoneyEvent>({
        kind: "money", value: token.value!, start: index, end: index + 1,
        old: reduced || before.some((word) => oldPrice.has(word)) || /^(before|formerly)$/.test(low(index + 1)),
        next: after > index + 1 && (opensPack(after) || (kind(after) === "number" && opensPack(after + 1))),
        each: eachWords.has(low(index + 1)) || before[0] === "at" || before[0] === "@",
      });
      continue;
    }

    if (token.kind === "number") {
      const count = token.value!, times = kind(index + 1) === "times" && kind(index + 2) === "size", at = index + (times ? 2 : 1);
      if (kind(at + 1) === "unit" && (kind(at) === "size" || kind(at) === "sizeName")) {
        const unit = tokens[at + 1]!.unit!;
        index = add<PackEvent>({ kind: "pack", count, ...(times && { times }), pack: kind(at) === "size" ? { unit, ...sizeFrom(tokens[at]!) } : { unit, sizeName: tokens[at]!.sizeName! }, start: index, end: at + 2 });
        continue;
      }
      if (times) {
        index = add<PackEvent>({ kind: "pack", count, times, sizeOnly: true, pack: { unit: measuredCode(tokens[at]!.measure!), ...sizeFrom(tokens[at]!) }, start: index, end: at + 1 });
        continue;
      }
      // "12 bottles per carton", "30 eggs in a tray".
      let after = at;
      while (after < at + 2 && (kind(after) === "unit" || (kind(after) === "word" && !filler.has(low(after))))) after += 1;
      const inside = /^(in|inside)$/.test(low(after));
      const holder = inside || /^(per|\/|a|each)$/.test(low(after)) ? pastOnes(inside ? after + 1 : after) : 0;
      if (after > at && holder && kind(holder) === "unit" && !isMeasured(tokens[holder]!.unit!)) {
        const item = tokens[after - 1]!;
        const pack: Pack = { unit: tokens[holder]!.unit!, items: count, item: item.unit ?? item.low };
        const end = sizeOfEach(holder + 1, pack) ?? holder + 1;
        // The item's own word stays free: in "30 eggs per tray" it is the product's name.
        const noun = item.unit ? null : after - 1;
        index = add<PackEvent>({ kind: "pack", pack, start: index, end });
        if (noun !== null) for (let word = at; word <= noun; word += 1) used.delete(word);
        continue;
      }
      if (kind(at) === "unit") {
        const { end, ...rest } = packAt(at);
        index = add<PackEvent>({ kind: "pack", count, ...rest, start: index, end });
        continue;
      }
      // "40 left", "stock: 40", "I have 40 mangoes".
      let last = at;
      while (last < at + 2 && kind(last) === "word" && !filler.has(low(last))) last += 1;
      let from = index - 1;
      while (kind(from) === "pause" || /^(is|of|in|about|around)$/.test(low(from))) from -= 1;
      if (inStock.has(low(low(last) === "in" ? last + 1 : last)) || /^(have|got|stock|quantity|qty|available|left|remaining)$/.test(low(from))) {
        index = add<StockEvent>({ kind: "stock", count, noun: last > at, start: index, end: index + 1 });
        continue;
      }
      index += 1;
      continue;
    }

    if (token.kind === "size") {
      // "1L x 12 carton": twelve of them, in a carton when one is named.
      if (kind(index + 1) === "times" && kind(index + 2) === "number") {
        const count = tokens[index + 2]!.value!, unit = kind(index + 3) === "unit" && !isMeasured(tokens[index + 3]!.unit!) ? tokens[index + 3]!.unit! : null;
        index = unit ? add<PackEvent>({ kind: "pack", pack: { unit, items: count, ...sizeFrom(token) }, start: index, end: index + 4 })
          : add<PackEvent>({ kind: "pack", count, times: true, sizeOnly: true, pack: { unit: measuredCode(token.measure!), ...sizeFrom(token) }, start: index, end: index + 3 });
        continue;
      }
      // "5kg and 25kg bags": both are bags.
      let at = index + 1;
      const sizes = [token];
      while ((kind(at) === "pause" || /^(and|or|&|\/)$/.test(low(at))) && kind(at + 1) === "size") { sizes.push(tokens[at + 1]!); at += 2; }
      const holder = pastOnes(low(at) === "in" ? at + 1 : at);
      if (kind(holder) === "unit" && !isMeasured(tokens[holder]!.unit!) && (holder === at || sizes.length === 1)) {
        const approximate = isAbout(index - 1);
        for (const size of sizes) add<PackEvent>({ kind: "pack", pack: { unit: tokens[holder]!.unit!, ...sizeFrom(size), ...(approximate && { approximate }) }, start: index, end: holder + 1 });
        index = holder + 1;
        continue;
      }
      index = add<PackEvent>({ kind: "pack", sizeOnly: true, pack: { unit: measuredCode(token.measure!), ...sizeFrom(token) }, start: index, end: index + 1 });
      continue;
    }

    if (token.kind === "sizeName" && kind(index + 1) === "unit" && !isMeasured(tokens[index + 1]!.unit!)) {
      const { pack, end, holds } = packAt(index + 1);
      index = add<PackEvent>({ kind: "pack", pack: { ...pack, sizeName: token.sizeName! }, ...(holds && { holds }), start: index, end });
      continue;
    }
    if (token.kind === "unit") {
      const { end, ...rest } = packAt(index);
      index = add<PackEvent>({ kind: "pack", ...rest, start: index, end });
      continue;
    }
    index += 1;
  }
  return events;
}

const samePack = (a: Pack, b: Pack) => a.unit === b.unit && a.quantity === b.quantity && a.measure === b.measure && a.items === b.items && a.sizeName === b.sizeName;
const sized = (pack: Pack) => Boolean(pack.quantity || pack.items || pack.sizeName);

/**
 * Step 2: which price and stock belong to which package.
 * @param later sentences about goods that are still to come ("next month"): their numbers are places to reserve, not stock.
 */
function settle(tokens: readonly Token[], events: readonly Event[], units: readonly SellingUnit[], later: ReadonlySet<number>) {
  const options: Option[] = [], general: string[] = [];
  let current: Option | null = null;
  // Packages named since the last price, in this sentence: the next price is for them.
  let waiting: Option[] = [];
  // Said before any package was named.
  let early: number | null = null, earlyWas: number | null = null, earlyStock: { count: number; sentence: number } | null = null;
  const nameOf = (option: Option) => packName(option.pack, units);
  const between = (a: Place, b: Place) => tokens.slice(Math.min(a.end, b.end), Math.max(a.start, b.start));

  const give = (option: Option, value: number, old: boolean) => {
    if (old) { option.was = value; return; }
    if (option.price === value || option.askedPrice) return;
    if (option.price !== undefined) {
      option.asks.push(`You wrote two prices for the ${nameOf(option)}: ${money(option.price)} and ${money(value)}. Enter the right one.`);
      delete option.price;
      option.askedPrice = true;
    } else option.price = value;
  };
  const supply = (option: Option, count: number, sentence: number) => {
    const key = later.has(sentence) ? "reserve" : "stock";
    if (option.askedStock) return;
    if (option[key] !== undefined && option[key] !== count) {
      option.asks.push(`You wrote two amounts for the ${nameOf(option)}: ${option[key]} and ${count}. Enter the right one.`);
      delete option[key];
      option.askedStock = true;
    } else option[key] = count;
  };

  /** The option a package means: one already mentioned, or a new one. Null when it could be several of them. */
  const locate = (event: PackEvent): Option | null => {
    const { pack } = event;
    const same = options.find((option) => option.pack && samePack(option.pack, pack));
    if (same && (sized(pack) || isMeasured(pack.unit))) return same;
    if (event.sizeOnly) {
      const bySize = options.filter((option) => option.pack && option.pack.quantity === pack.quantity && option.pack.measure === pack.measure && !option.pack.items);
      if (bySize.length === 1) return bySize[0]!;
      // "Each bag is ... 25kg": the size of the bag just mentioned, unless that one already has its price.
      if (current?.pack && !isMeasured(current.pack.unit) && !sized(current.pack) && current.price === undefined) {
        current.pack.quantity = pack.quantity!;
        current.pack.measure = pack.measure!;
        return current;
      }
    } else if (!sized(pack)) {
      const alike = options.filter((option) => option.pack?.unit === pack.unit);
      const open = alike.filter((option) => (event.count ? option.stock === undefined && option.reserve === undefined : option.price === undefined));
      if (alike.length === 1) return alike[0]!;
      if (open.length === 1) return open[0]!;
      if (alike.length > 1) return null;
    } else {
      // "Rice by the bag ... a 25kg bag": the bag now has its size.
      const bare = options.filter((option) => option.pack?.unit === pack.unit && !sized(option.pack));
      if (bare.length === 1) { bare[0]!.pack = { ...pack }; return bare[0]!; }
    }
    const made: Option = { pack: { ...pack }, asks: [], sentence: event.sentence };
    options.push(made);
    return made;
  };

  /** "10 bags GH₵450": one bag, or all ten? Only "each", "at", a pause or words about stock settle it. */
  const unclearPrice = (event: PackEvent | undefined, price: Event | undefined): price is MoneyEvent => {
    if (!event?.count || event.count < 2 || price?.kind !== "money" || price.old || price.each || price.sentence !== event.sentence) return false;
    if (event.times) return true;
    if (price.start < event.start && !price.next) return false;
    return !between(event, price).some((token) => token.kind === "pause" || eachWords.has(token.low) || inStock.has(token.low) || token.low === "at" || token.low === "@");
  };

  const askWhole = (option: Option, value: number, count: number) => {
    option.asks.push(`Is ${money(value)} for one ${nameOf(option)}, or for all ${count}? Enter the price of one.`);
    option.askedPrice = true;
    delete option.price;
    // Then the ten may be one purchase, so they aren't taken for the stock either.
    if (!option.sure) delete option.stock;
  };

  for (let index = 0; index < events.length; index += 1) {
    const event = events[index]!, next = events[index + 1], previous = events[index - 1];
    if (event.kind === "pack") {
      const option = locate(event), count = event.count ?? 0;
      if (!option) {
        if (count > 1) general.push(`You wrote ${count} ${pluralOf(packName({ unit: event.pack.unit }, units))}, but not which size. Enter how many you have of each.`);
        early = null;
        waiting = [];
        continue;
      }
      if (event.holds) option.asks.push(`Say how many are in the ${nameOf(option)}.`);
      if (earlyStock) { supply(option, earlyStock.count, earlyStock.sentence); earlyStock = null; }
      // One of something is a way to say it ("1 bag GH₵95"), not the stock, unless it says so ("1 bag left").
      const owned = tokens.slice(Math.max(0, event.start - 3), event.start).some((token) => token.low === "have" || token.low === "got" || token.low === "stock");
      const leftover = tokens.slice(event.end, event.end + 3).some((token) => inStock.has(token.low));
      if (!event.times && (count > 1 || (count === 1 && (owned || leftover)))) { supply(option, count, event.sentence); option.sure ||= owned || leftover; }
      if (count) option.counted = event;
      if (earlyWas !== null) { give(option, earlyWas, true); earlyWas = null; }
      if (previous && unclearPrice(event, previous)) askWhole(option, previous.value, count);
      else if (early !== null) give(option, early, false);
      early = null;
      if (waiting.includes(option) || (waiting[0] && waiting[0].sentence !== event.sentence)) waiting = [];
      option.sentence = event.sentence;
      if (option.price === undefined && !option.askedPrice) waiting.push(option);
      current = option;
    } else if (event.kind === "money") {
      if (event.next && next?.kind === "pack") { if (event.old) earlyWas = event.value; else early = event.value; continue; }
      // "5kg and 25kg bags at GH₵95 and GH₵450": as many prices as packages, in the same order.
      const run: MoneyEvent[] = [event];
      for (let at = index + 1; at < events.length; at += 1) {
        const price = events[at]!;
        if (price.kind !== "money" || price.old || event.old || !between(run.at(-1)!, price).every((token) => token.kind === "pause" || /^(and|&)$/.test(token.low))) break;
        run.push(price);
      }
      if (run.length > 1 && waiting.length === run.length) {
        run.forEach((price, at) => give(waiting[at]!, price.value, false));
        index += run.length - 1;
        waiting = [];
      } else if (waiting.length > 1 && !event.old) {
        for (const option of waiting) { option.asks.push(`Is ${money(event.value)} for the ${nameOf(option)}? Enter its price.`); option.askedPrice = true; }
        waiting = [];
      } else if (current) {
        const option: Option = waiting[0] ?? current;
        if (option.price === undefined && !option.askedPrice && unclearPrice(option.counted, event)) askWhole(option, event.value, option.counted!.count!);
        else give(option, event.value, event.old);
        if (!event.old) waiting = [];
      } else if (event.old) earlyWas = event.value;
      else if (early !== null) { general.push(`You wrote more than one price: ${money(early)} and ${money(event.value)}.`); early = null; }
      else early = event.value;
    } else {
      const key = later.has(event.sentence) ? "reserve" : "stock";
      const open = options.filter((option) => option[key] === undefined);
      const here = open.filter((option) => option.sentence === event.sentence);
      const option = here.length === 1 ? here[0]! : open.length === 1 ? open[0]! : null;
      // "200 eggs left" says nothing about how many trays that is.
      const loose = event.noun && !!option?.pack && option.pack.unit !== "piece";
      if (option && !loose) supply(option, event.count, event.sentence);
      else if (!options.length) earlyStock = event;
      else if (option) {
        option.asks.push(`You have ${event.count}, but we don't know how many of "${nameOf(option)}" that makes. Enter the stock.`);
        option.askedStock = true;
      } else general.push(`You wrote ${event.count} in stock, but not of which size. Enter how many you have of each.`);
    }
  }
  return { options, general, early, earlyWas, earlyStock };
}

interface Run { from: number; to: number; match: ReturnType<typeof bestMatch> }
const textOf = (tokens: readonly Token[], from: number, to: number) => tokens.slice(from, to).map((token) => token.text).join(" ");
/** The stretches of words that could name a product. */
function nameRuns(tokens: readonly Token[], used: ReadonlySet<number>, types: readonly ProductType[]): Run[] {
  const runs: Run[] = [];
  const named = (index: number) => {
    const token = tokens[index];
    return !!token && !used.has(index) && (token.kind === "word" || token.kind === "sizeName") && !filler.has(token.low.replace(/['’]/g, ""));
  };
  for (let from = 0; from < tokens.length; from += 1) {
    if (!named(from)) continue;
    let to = from + 1;
    while (named(to)) to += 1;
    runs.push({ from, to, match: bestMatch(textOf(tokens, from, to), types) });
    from = to;
  }
  return runs;
}

/**
 * Where a second product starts ("Local rice 5kg GH₵95. Beans 5kg GH₵100"), or null. It has to open its own part of the
 * text, after the first one's price or size, and have a price or size too: "good with fish" is no second product.
 */
function secondProduct(tokens: readonly Token[], runs: readonly Run[]) {
  const known = runs.filter((run) => run.match), first = known[0];
  const facts = (from: number, to: number) => tokens.slice(from, to).some((token) => token.kind === "money" || token.kind === "size");
  for (const run of known.slice(1)) {
    if (run.match!.type === first!.match!.type || /^(with|for)$/.test(tokens[run.from - 1]?.low ?? "")) continue;
    // Back over "10 bags of" to the pause, price or "and" before it.
    let start = run.from;
    const joins = (token: Token) => token.low === "and" || token.low === "&";
    while (start > 0 && !["stop", "pause", "money"].includes(tokens[start - 1]!.kind) && !joins(tokens[start - 1]!) && (tokens[start - 1]!.kind !== "word" || filler.has(tokens[start - 1]!.low))) start -= 1;
    const opened = start === 0 || tokens[start - 1]!.kind !== "word" || joins(tokens[start - 1]!);
    let end = run.to;
    while (end < tokens.length && tokens[end]!.kind !== "stop") end += 1;
    if (opened && facts(first!.from, start) && facts(start, end)) return { start, name: run.match!.type.name };
  }
  return null;
}

/** Step 3: the product's name as the seller wrote it, and its type. The longest phrase wins, then the first. */
function readName(tokens: readonly Token[], runs: readonly Run[]) {
  const best = runs.reduce<Run | null>((found, run) => (run.match && (!found || run.match.words > found.match!.words) ? run : found), null);
  const run = best ?? runs[0];
  if (!run) return { name: "", type: null };
  let { from } = run;
  // Praise goes, up to the words that say what it is. A name is never only praise.
  const stays = best ? from + best.match!.from : run.to - 1;
  while (from < stays && praise.has(tokens[from]!.low)) from += 1;
  // "Watermelon large GH₵30": the size isn't part of the name.
  let { to } = run;
  while (to > from + 1 && tokens[to - 1]!.kind === "sizeName") to -= 1;
  const text = textOf(tokens, from, to);
  const calm = text === text.toUpperCase() ? text.toLowerCase() : text;
  return { name: (calm[0]!.toUpperCase() + calm.slice(1)).slice(0, 120), type: best?.match?.type ?? null };
}

const comingSoon = /\btomorrow\b|\bnext (week|month|year|season|harvest)\b|\bcoming soon\b|\bpre ?-? ?orders?\b|\b(will|would) (have|be|arrive|come|get|harvest)\b|\barriv(e|es|ing)\b|\bexpect(ed|ing)\b/;
/** The sentences about goods that aren't here yet. */
function laterSentences(tokens: readonly Token[]): ReadonlySet<number> {
  const sentences = [{ text: "", dated: false }];
  for (const token of tokens) {
    const sentence = sentences.at(-1)!;
    if (token.kind === "stop") sentences.push({ text: "", dated: false });
    else { sentence.text += ` ${token.low}`; sentence.dated ||= token.kind === "date"; }
  }
  return new Set(sentences.flatMap(({ text, dated }, index) => (comingSoon.test(text) || (dated && /\b(available|ready)\b/.test(text)) ? [index] : [])));
}

/** One option as the form's own fields. What wasn't said stays empty; stock isn't "0" unless it is a pre-order. */
function draftFor(option: Option, key: string, units: readonly SellingUnit[], type: ProductType | null, later: boolean): OptionDraft {
  const { pack } = option;
  const blank = blankOption(key);
  const isUnit = (code: string) => units.some((unit) => unit.code === code);
  /** What the pack holds, in the form's terms. Left empty when the seller didn't say and the type only has a guess. */
  const itemUnit = () => {
    const own = type && !isUnit(type.item) ? type.item : "";
    if (!pack?.item) return own;
    return isUnit(pack.item) ? pack.item : singular(pack.item) === own ? own : "";
  };
  const size = (): Partial<OptionDraft> => {
    if (!pack) return {};
    const amount = pack.quantity ? { packageQuantity: String(pack.quantity), measurementUnit: pack.measure!, approximate: pack.approximate === true } : {};
    if (pack.items) return { ...amount, pack: "items", itemCount: String(pack.items), itemUnit: itemUnit(), ...(pack.sizeName && { sizeName: pack.sizeName }) };
    if (pack.sizeName && !isMeasured(pack.unit)) return { ...amount, pack: "named", sizeName: pack.sizeName };
    return pack.quantity && !isMeasured(pack.unit) ? { ...amount, pack: "amount" } : amount;
  };
  return {
    ...blank, ...(pack && unitFields(blank, pack.unit, units, type)), ...size(),
    price: option.price === undefined ? "" : String(option.price), originalPrice: option.was === undefined ? "" : String(option.was),
    stock: later ? "0" : option.stock === undefined ? "" : String(option.stock),
    ...(later && { availability: "pre-order" as const, preorder: { ...blank.preorder, limit: option.reserve === undefined ? "" : String(option.reserve) } }),
  };
}

/** Reads a seller's text. @param categories the main categories that can be chosen (slugs). */
export function readQuickEntry(text: string, catalogue: ProductCatalogue, units: readonly SellingUnit[], categories: readonly string[]): QuickResult {
  const phrases = catalogue.types.flatMap((type) => type.words.filter((word) => word.includes(" ")));
  const questions: Question[] = [];
  const ask = (about: Question["about"], ...texts: string[]) => { for (const entry of texts) if (!questions.some((question) => question.text === entry)) questions.push({ about, text: entry }); };
  const missing = (about: Question["about"], entry: string) => { questions.push({ about, text: entry, missing: true }); };

  let tokens = tokenise(text.slice(0, MAX_QUICK_TEXT), units, phrases);
  let used = new Set<number>();
  let events = readEvents(tokens, used), runs = nameRuns(tokens, used, catalogue.types);
  // One product at a time: the price of another product must never end up on this one.
  const second = secondProduct(tokens, runs);
  if (second) {
    tokens = tokens.slice(0, second.start);
    used = new Set();
    events = readEvents(tokens, used);
    runs = nameRuns(tokens, used, catalogue.types);
  }

  const { name, type } = readName(tokens, runs);
  const category = (type && categoryOf(catalogue, type)) || "";
  const usable = categories.includes(category);
  if (!name) missing("product", "Write the product's name.");
  else if (!type) questions.push({ about: "product", text: "We don't know this product. Check its name, then tap its category and what it is.", needsCategory: true });
  else if (!usable) ask("product", "Tap the product's category.");
  if (second) ask("product", `You also wrote about ${second.name}. Add it afterwards, as a product of its own.`);
  if (/\borganic\b/i.test(text)) ask("product", 'Turn on "Certified organic" yourself if you have the certificate.');

  const later = laterSentences(tokens);
  const { options, general, early, earlyWas, earlyStock } = settle(tokens, events, units, later);
  // A price or stock without any package: "Mangoes GH₵5 each, 40 left" are sold by the piece; otherwise how is asked.
  if (!options.length && (early !== null || earlyStock)) {
    const single = events.some((event) => event.kind === "money" && event.each) && !!type?.units.includes("piece");
    options.push({ pack: single ? { unit: "piece", quantity: 1, measure: "pieces" } : null, asks: [], sentence: 0, ...(early !== null && { price: early }), ...(earlyWas !== null && { was: earlyWas }), ...(earlyStock && { [later.has(earlyStock.sentence) ? "reserve" : "stock"]: earlyStock.count }) });
  }

  const shown = options.slice(0, MAX_OPTIONS);
  const reserved = shown.some((option) => option.reserve !== undefined);
  // With "next month" and no numbers at all, every size is on pre-order; a size with stock never is.
  const isLater = (option: Option) => option.stock === undefined && (reserved ? option.reserve !== undefined : later.size > 0 && shown.every((entry) => entry.stock === undefined));
  if (!shown.length) missing("prices", "Tap how you sell it, then enter its price and stock.");
  // Sizes that miss the same thing share one line.
  const priceless: string[] = [], uncounted: string[] = [];
  for (const option of shown) {
    const label = packName(option.pack, units), prefix = option.pack ? `${label[0]!.toUpperCase()}${label.slice(1)}: ` : "";
    if (option.was !== undefined && option.price !== undefined && option.was <= option.price) {
      option.asks.push(`${prefix}the old price (${money(option.was)}) isn't higher than the new one, so we left it out.`);
      delete option.was;
    }
    if (option.pack?.items && (option.pack.items < 2 || option.pack.items > MAX_ITEMS || !Number.isInteger(option.pack.items))) delete option.pack.items;
    if (!option.pack) missing("prices", "Tap how you sell it, such as a bag or a kilogram.");
    ask("prices", ...option.asks);
    if (option.price === undefined && !option.askedPrice) priceless.push(label);
    const holds = option.pack?.items ? draftFor(option, "check", units, type, false).itemUnit : "known";
    if (!holds) missing("prices", `${prefix}tap what is inside.`);
    if (isLater(option)) ask("prices", `${prefix}this looks like a pre-order. Choose the day you expect it, the last day to order, and how many one customer can order.`);
    else if (option.stock === undefined && !option.askedStock) uncounted.push(label);
    else if (option.reserve !== undefined) ask("prices", `${prefix}${option.reserve} more are coming later. We only filled in what you have now.`);
  }
  const which = (labels: string[]) => (shown.length === 1 && !shown[0]!.pack ? "" : `: ${labels.join(", ")}`);
  if (priceless.length) missing("prices", `Enter the price${which(priceless)}.`);
  if (uncounted.length) missing("prices", `Enter how many you have${which(uncounted)}.`);
  if (later.size && !reserved && shown.some((option) => option.stock !== undefined)) ask("prices", 'You wrote about a later date. If it isn\'t here yet, tap "On pre-order".');
  ask("prices", ...general);
  if (options.length > MAX_OPTIONS) ask("prices", `A product can have up to ${MAX_OPTIONS} sizes. We filled in the first ${MAX_OPTIONS}.`);
  // The "2." in front of a line only numbers it.
  const numbers = (index: number) => tokens[index]!.kind === "number" && tokens[index + 1]?.kind === "stop" && (index === 0 || tokens[index - 1]!.kind === "stop");
  const missed = tokens.filter((token, index) => !used.has(index) && ["money", "number", "unclear"].includes(token.kind) && !numbers(index));
  if (missed.length) ask("prices", `We didn't know what to do with ${missed.slice(0, 4).map((token) => `"${token.text.trim()}"`).join(", ")}.`);

  return {
    name, category: usable ? category : "", productType: usable && type ? type.code : "", questions,
    drafts: shown.length ? shown.map((option, index) => draftFor(option, `new-${index + 1}`, units, type, isLater(option))) : [{ ...blankOption("new-1"), stock: "" }],
    found: !!type || (!!name && shown.length > 0) || shown.some((option) => option.pack !== null),
  };
}
