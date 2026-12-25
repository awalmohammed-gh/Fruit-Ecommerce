/**
 * vercel.json sends the link readers of WhatsApp, Facebook and the like to the server, which answers with the page's name
 * and picture (backend/services/storefront.ts, sharedPage). Everybody else must keep getting the shop itself.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

type Rewrite = { source: string; has?: { value: string }[]; destination: { service: string } };
const { rewrites } = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")) as { rewrites: Rewrite[] };
const rules = rewrites.filter((rule) => rule.has);
/** Whether this program, asking for this address, is sent to the server for the short page. */
const short = (address: string, program: string) => rules.some((rule) => new RegExp(`^${rule.source}$`).test(address) && rule.has!.every(({ value }) => new RegExp(value).test(program)));

const readers = ["WhatsApp/2.24.7.79 A", "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)", "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)", "TelegramBot (like TwitterBot)", "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)"];
const people = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  // Pages opened inside the Facebook and WhatsApp apps.
  "Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/480.0.0.0;]",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/2.24",
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
];

test("link readers get the short page for the pages people share", () => {
  for (const program of readers) for (const address of ["/", "/products", "/products/fresh-mangoes", "/vendors/accra-fresh", "/category/fruit", "/promotions/christmas-market", "/deals"])
    assert.ok(short(address, program), `${program} ${address}`);
});
test("people and search engines always get the shop", () => {
  for (const program of people) assert.equal(short("/products/fresh-mangoes", program), false, program);
});
test("private pages and files are never sent there", () => {
  for (const address of ["/account", "/my-orders/123", "/admin/dashboard", "/products/a/b", "/assets/index.js", "/favicon.png"]) assert.equal(short(address, readers[0]!), false, address);
  assert.ok(rules.every((rule) => rule.destination.service === "backend"));
});
