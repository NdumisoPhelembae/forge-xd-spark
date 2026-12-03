import { test } from "node:test";
import assert from "node:assert/strict";
import { judgeDone, rankActions, type Action } from "./actions";

const a = (
  key: string,
  kind: Action["kind"],
  value: number,
  page: string | null = null,
): Action => ({
  key,
  kind,
  title: key,
  detail: "",
  value,
  valueLabel: "",
  page,
  keyword: null,
  tab: "ctr",
});

test("actions rank by value, skip done ones and repeats", () => {
  const list = [
    a("rewrite:x", "rewrite", 50, "/x"),
    a("links:x", "links", 80, "/x"),
    a("links:x2", "links", 30, "/x"),
    a("audit:broken", "audit", 200),
    a("losing:/y", "losing", 10, "/y"),
  ];
  const ranked = rankActions(list, new Set(["losing:/y"]), 10);
  assert.deepEqual(
    ranked.map((r) => r.key),
    ["audit:broken", "links:x", "rewrite:x"],
  );
});

test("done actions are judged on 4 weeks before and after", () => {
  const w = (clicks: number, position: number) => ({ clicks, impressions: 1000, position });
  assert.equal(judgeDone(w(100, 8), w(130, 7), true).verdict, "better");
  assert.equal(judgeDone(w(100, 8), w(80, 9), true).verdict, "worse");
  assert.equal(
    judgeDone(w(100, 8), w(102, 6.5), true).verdict,
    "better",
    "same clicks, up 1.5 places",
  );
  assert.equal(judgeDone(w(100, 8), w(103, 8), true).verdict, "same");
  assert.equal(judgeDone(w(100, 8), w(100, 8), false).verdict, "waiting");
  assert.match(
    judgeDone(w(100, 8), w(130, 7), true).sentence,
    /clicks 100 → 130, position 8\.0 → 7\.0/,
  );
});
