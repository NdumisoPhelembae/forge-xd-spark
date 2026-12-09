import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanPending } from "./page-checks";

const now = Date.parse("2026-12-09T20:00:00Z");
const good = {
  url: "https://ghosttraders.co/what-is-an-order-block/",
  keyphrase: "order block",
  score: 72.4,
  band: "Good start",
  fixes: [
    { title: "Keyphrase in title", message: "Add it near the start." },
    { message: "no title" },
  ],
  checkedAt: "2026-12-09T19:55:00Z",
};

test("a free audit from the browser is checked before it is saved", () => {
  const ok = cleanPending(good, now)!;
  assert.equal(ok.score, 72);
  assert.deepEqual(ok.fixes, [{ title: "Keyphrase in title", message: "Add it near the start." }]);
  assert.equal(cleanPending({ ...good, url: "javascript:alert(1)" }, now), null);
  assert.equal(cleanPending({ ...good, score: 140 }, now), null);
  assert.equal(cleanPending({ ...good, keyphrase: "" }, now), null);
  assert.equal(cleanPending({ ...good, checkedAt: "2026-11-01T00:00:00Z" }, now), null, "too old");
  assert.equal(cleanPending("text", now), null);
});
