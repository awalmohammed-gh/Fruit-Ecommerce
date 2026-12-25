/**
 * Words must be readable for people with weaker eyes and on a phone in the sun: at least 4.5 to 1 between a word and what
 * is behind it (the WCAG AA rule). The system audit found orange labels far below that; these are the ones that were fixed.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const theme = Object.fromEntries([...css("index.css").matchAll(/(--color-[\w-]+):\s*(#[0-9a-f]{6})/g)].map(([, name, value]) => [name, value!]));
const hex = (value: string) => (value === "white" || value === "#fff" ? "#ffffff" : value.replace(/^var\((.+)\)$/, (_, name: string) => theme[name] ?? name));

/** How strong the light of a colour is, 0 (black) to 1 (white). */
function light(colour: string) {
  assert.match(colour, /^#[0-9a-f]{6}$/);
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16) / 255).map((part) => (part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}
function contrast(first: string, second: string) {
  const [low, high] = [light(hex(first)), light(hex(second))].sort((a, b) => a - b);
  return (high! + 0.05) / (low! + 0.05);
}

test("the orange labels and buttons can be read", () => {
  const labels = { "pages/market.css": [".catalog-discount", ".catalog-delivery-cta"], "pages/deals.css": [".deal-card-discount"], "pages/promotions.css": [".promo-banner-button", ".promo-banner-label"], "pages/sellerCenter/seller-center.css": [".sc-button-primary"] };
  for (const [file, names] of Object.entries(labels)) for (const name of names) {
    // The rule that names its colours: a name can also be written in a list without them.
    const rule = [...css(file).matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, selector]) => selector!.trim() === name).map(([, , body]) => body!).find((body) => /background:/.test(body));
    const value = (key: string) => rule?.match(new RegExp(`(?:^|[;\\s])${key}:\\s*([^;]+)`))?.[1]?.trim() ?? "";
    const found = contrast(value("color"), value("background"));
    assert.ok(found >= 4.5, `${name}: ${found.toFixed(1)}`);
  }
  // A campaign banner's words stand on its light shade.
  for (const words of ["#14331f", "#2c4734", "#9a3b06"]) assert.ok(contrast(words, "#ebf5dd") >= 4.5, `${words} on a campaign banner`);
});

test("the shop's text colours can be read on its backgrounds", () => {
  for (const words of ["--color-app-orange-dark", "--color-app-green", "--color-app-text-light"]) for (const behind of ["#ffffff", theme["--color-app-cream"]!]) {
    const found = contrast(theme[words]!, behind);
    assert.ok(found >= 4.5, `${words} on ${behind}: ${found.toFixed(2)}`);
  }
});
