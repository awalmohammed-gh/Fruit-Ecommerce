/**
 * The guest's Recently Viewed list kept in the browser (src/utils/recentList.ts): newest first, no repeats, at
 * most 20, and a damaged saved value is ignored rather than breaking the home page.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRecent, RECENT_LIMIT, withView } from "../src/utils/recentList.ts";

const id = (n: number) => n.toString(16).padStart(24, "0");

test("a viewed product moves to the front without repeats", () => {
  let list = withView([], id(1), 1);
  list = withView(list, id(2), 2);
  list = withView(list, id(1), 3);
  assert.deepEqual(list, [{ id: id(1), at: 3 }, { id: id(2), at: 2 }]);
});

test("at most 20 products are kept, the oldest dropped", () => {
  let list = withView([], id(0), 0);
  for (let n = 1; n <= 25; n++) list = withView(list, id(n), n);
  assert.equal(list.length, RECENT_LIMIT);
  assert.equal(list[0]!.id, id(25));
  assert.equal(list.at(-1)!.id, id(6));
});

test("a damaged or edited saved value is ignored", () => {
  assert.deepEqual(parseRecent(null), []);
  assert.deepEqual(parseRecent("not json"), []);
  assert.deepEqual(parseRecent('{"id":"x"}'), []);
  assert.deepEqual(parseRecent(JSON.stringify([{ id: "short", at: 1 }, { id: id(7), at: "soon" }, { id: id(8), at: 5 }, null])), [{ id: id(8), at: 5 }]);
});
