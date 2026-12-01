import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildScan,
  cleanImpressions,
  cleanScanPages,
  ExportReadError,
  impressionsTrend,
  joinPages,
  readGenAiExport,
  type ScanPage,
} from "./ai-visibility";

const days = (n: number, per: number) =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(2026, 8, 1) + i * 86_400_000).toISOString().slice(0, 10);
    return `${d},${per}`;
  }).join("\n");

test("reads the Search Console Generative AI export", () => {
  const data = readGenAiExport([
    {
      name: "Pages.csv",
      text: "Top pages,Impressions\nhttps://x.com/a,1,200\nhttps://x.com/b,30\n",
    },
    { name: "Chart.csv", text: `Date,Impressions\n${days(60, 10)}` },
    { name: "Countries.csv", text: "Country,Impressions\nSouth Africa,500" },
    { name: "Filters.csv", text: "Filter,Value\nSearch type,Web" },
  ]);
  assert.equal(data.pages.length, 2);
  assert.equal(data.days.length, 60);
  assert.equal(data.total, 600);
  assert.equal(data.start, "2026-09-01");
  const t = impressionsTrend(data);
  assert.equal(t.now, 280);
  assert.equal(t.before, 280);
});

test("rejects a file that is not the export", () => {
  assert.throws(
    () => readGenAiExport([{ name: "x.csv", text: "Query,Clicks\nseo,4" }]),
    ExportReadError,
  );
});

test("cleans uploaded impressions", () => {
  assert.equal(cleanImpressions({ pages: [{ url: "javascript:x", impressions: 4 }] }), null);
  const c = cleanImpressions({ pages: [{ url: "https://x.com/", impressions: "12" }], days: [] });
  assert.equal(c?.total, 12);
});

const page = (over: Partial<ScanPage>): ScanPage => ({
  url: "https://x.com/",
  kind: "home",
  title: "Home",
  score: 60,
  rating: "developing",
  weakest: [{ label: "Answer first", rating: "weak", fix: "Lead with the answer." }],
  readable: "strong",
  ...over,
});

test("site scan averages pages and flags pages without HTML text", () => {
  const scan = buildScan(
    [page({}), page({ url: "https://x.com/b", kind: "article", score: 80, readable: "weak" })],
    null,
  );
  assert.equal(scan.score, 70);
  assert.equal(scan.gates.javascript.rating, "weak");
  assert.equal(scan.gates.crawlers, null);
  assert.equal(buildScan([page({})], null).gates.javascript.rating, "strong");
});

test("cleans scan pages from the browser", () => {
  const out = cleanScanPages([page({ score: 140 }), { score: "x" }, null]);
  assert.equal(out.length, 1);
  assert.equal(out[0]!.score, 100);
});

test("joins impressions, visits and scores by page", () => {
  const rows = joinPages(
    {
      start: null,
      end: null,
      total: 50,
      pages: [
        { url: "https://x.com/blog/a/", impressions: 40 },
        { url: "https://x.com/", impressions: 10 },
      ],
      days: [],
    },
    [
      { page: "/blog/a", sessions: 3 },
      { page: "/pricing", sessions: 5 },
      { page: "(not set)", sessions: 9 },
    ],
    buildScan([page({}), page({ url: "https://x.com/blog/a", kind: "article", score: 45 })], null),
    "x.com",
  );
  assert.equal(rows[0]!.path, "/blog/a");
  assert.equal(rows[0]!.aiImpressions, 40);
  assert.equal(rows[0]!.aiVisits, 3);
  assert.equal(rows[0]!.score, 45);
  assert.equal(rows[0]!.weakest, "Answer first");
  const pricing = rows.find((r) => r.path === "/pricing")!;
  assert.equal(pricing.url, "https://x.com/pricing");
  assert.equal(pricing.score, null);
  assert.ok(!rows.some((r) => r.path.includes("not set")));
});
