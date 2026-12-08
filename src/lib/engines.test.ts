import { test } from "node:test";
import assert from "node:assert/strict";
import { compareEngines, crawlKind, missingOnBing, pageKey, type EngineRow } from "./engines";

const r = (key: string, clicks: number, impressions: number, position: number): EngineRow => ({
  key,
  clicks,
  impressions,
  position,
});

test("searches Bing ranks well and Google does not, and the other way round", () => {
  const google = [
    r("order block pdf", 2, 400, 14),
    r("Fair Value Gap", 60, 900, 3),
    r("kill zone times", 30, 500, 2),
    r("ghost trading", 80, 300, 1),
  ];
  const bing = [
    r("order block pdf", 3, 30, 3),
    r("fair value gap", 0, 40, 18),
    r("ghost trading", 19, 120, 1.7),
  ];
  const { betterOnBing, betterOnGoogle } = compareEngines(google, bing);
  assert.deepEqual(
    betterOnBing.map((s) => s.query),
    ["order block pdf"],
  );
  assert.deepEqual(
    betterOnGoogle.map((s) => [s.query, s.bing ? "ranked" : "not shown"]),
    [
      ["fair value gap", "ranked"],
      ["kill zone times", "not shown"],
    ],
    "case and spacing do not split a search; ranking well on both is not listed",
  );
});

test("pages with Google clicks that Bing never showed, matched across address forms", () => {
  assert.equal(pageKey("https://www.Example.com/a/?x=1"), "example.com/a");
  const missing = missingOnBing(
    [
      r("https://example.com/a/", 40, 900, 3),
      r("https://example.com/b/", 20, 300, 4),
      r("https://example.com/c/", 2, 50, 9),
    ],
    [r("http://www.example.com/a", 4, 60, 5), r("https://example.com/b/", 0, 0, 0)],
  );
  assert.deepEqual(
    missing.map((p) => p.key),
    ["https://example.com/b/"],
  );
});

test("Bing crawl issues: one kind per page, worst first, redirects left out", () => {
  assert.equal(crawlKind(404, 4), "not_found");
  assert.equal(crawlKind(503, 8), "server_error");
  assert.equal(crawlKind(200, 32 | 4), "malware");
  assert.equal(crawlKind(0, 256), "unreachable");
  assert.equal(crawlKind(200, 64), "blocked");
  assert.equal(crawlKind(301, 1), null);
  assert.equal(
    crawlKind(200, 16),
    null,
    "blocked on purpose is not a problem unless Bing says it matters",
  );
});
