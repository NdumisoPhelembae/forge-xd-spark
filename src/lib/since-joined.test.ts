import { test } from "node:test";
import assert from "node:assert/strict";
import { measureViews, sinceJoinedLines, type SinceJoined } from "./since-joined";

const data: SinceJoined = {
  joinedOn: "2026-09-01",
  firstCheckOn: null,
  measures: [
    { key: "clicks", before: 400, now: 300 },
    { key: "impressions", before: 10_000, now: 15_000 },
    { key: "page1", before: 12, now: 12 },
    { key: "ai_cited", before: 1, beforeOf: 10, now: 4, of: 12, since: "2026-09-07" },
  ],
};

test("gains lead, falls and flat measures follow in their usual order", () => {
  assert.deepEqual(
    measureViews(data).map((v) => v.key),
    ["impressions", "ai_cited", "clicks", "page1"],
  );
});

test("totals get a percentage, counts out of a total do not", () => {
  const v = measureViews(data);
  assert.equal(v.find((m) => m.key === "impressions")!.pct, 50);
  assert.equal(v.find((m) => m.key === "clicks")!.pct, -25);
  const ai = v.find((m) => m.key === "ai_cited")!;
  assert.equal(ai.pct, null);
  assert.equal(ai.value, "4 of 12");
  assert.equal(ai.was, "1 of 10");
});

test("the email sentence shows falls plainly and uses no dashes", () => {
  const [line] = sinceJoinedLines(data, "1 September 2026");
  assert.ok(line!.startsWith("Since you joined on 1 September 2026: Impressions up 5,000 (50%)"));
  assert.ok(line!.includes("Clicks from Google down 100 (25%), from 400 to 300"));
  assert.ok(line!.includes("Searches on page one the same at 12"));
  assert.ok(!/[—–]| - /.test(line!));
});

test("nothing to compare yet means no email line", () => {
  assert.deepEqual(sinceJoinedLines({ ...data, measures: [] }, "1 September 2026"), []);
});
