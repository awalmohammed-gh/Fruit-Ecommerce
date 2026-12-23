/** Tests for the search box's rules (src/utils/searchBox.ts). Pure functions, no browser. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { aroundTyped, askFor, MAX_LETTERS, moveChoice, searchesFrom, searchPath, visitOf } from "../src/utils/searchBox.ts";

test("asks from two letters or numbers, with the spaces tidied", () => {
  assert.deepEqual(["", " t ", "%%", "t.", "to", "  red   tomato ", "ɛb", "5k"].map(askFor), ["", "", "", "", "to", "red tomato", "ɛb", "5k"]);
  assert.equal(askFor("x".repeat(500)).length, MAX_LETTERS);
});

test("the full search's address keeps every symbol", () => {
  assert.equal(searchPath(" salt & pepper #1? "), "/search?q=salt%20%26%20pepper%20%231%3F");
});

test("arrow keys go through the list and back to the box", () => {
  assert.deepEqual([[-1, 1], [0, 1], [2, 1], [0, -1], [-1, -1]].map(([at, step]) => moveChoice(at!, step as 1 | -1, 3)), [0, 1, -1, -1, 2]);
  assert.equal(moveChoice(-1, 1, 0), -1);
});

test("searches to choose from: each name once, without the text already typed", () => {
  const names = ["Tomato", "Tomato paste", "tomato PASTE", "Cherry tomato", "Okra"];
  assert.deepEqual(searchesFrom(names, " tomato ", 8), ["Tomato paste", "Cherry tomato", "Okra"]);
  assert.deepEqual(searchesFrom(names, "", 2), ["Tomato", "Tomato paste"]);
});

test("what wasn't typed stands out", () => {
  assert.deepEqual(aroundTyped("Cherry Tomato paste", "tomato"), ["Cherry ", "Tomato", " paste"]);
  assert.deepEqual(aroundTyped("Mango", "mengo"), ["Mango", "", ""], "only sounds like it");
  assert.deepEqual(aroundTyped("Mango", ""), ["Mango", "", ""]);
});

test("a paid spot is one visit while the list stays open, and a new one the next time", () => {
  const first = {}, second = {};
  assert.equal(visitOf(first, "product:kale"), visitOf(first, "product:kale"));
  assert.notEqual(visitOf(first, "product:kale"), visitOf(first, "store:lake-farm"));
  assert.notEqual(visitOf(first, "product:kale"), visitOf(second, "product:kale"));
});
