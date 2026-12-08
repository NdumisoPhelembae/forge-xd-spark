import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decayMatrix,
  groupByPhrases,
  lastMonths,
  groupPages,
  groupQueries,
  isFile,
  matchesPattern,
  trendOf,
  validPattern,
  type ItemStat,
} from "./content-groups";

const S = "https://example.com";
const item = (key: string, now: number, prev = now, extra: Partial<ItemStat> = {}): ItemStat => ({
  key,
  now: { clicks: now, impressions: now * 20, position: 5 },
  prev: { clicks: prev, impressions: prev * 20, position: 6 },
  ...extra,
});

test("patterns: an address with * or a word the address contains", () => {
  assert.equal(matchesPattern("/courses/*", `${S}/courses/smc/`), true);
  assert.equal(matchesPattern("/courses/*", `${S}/courses/`), true);
  assert.equal(matchesPattern("/courses/*", `${S}/blog/courses/`), false);
  assert.equal(matchesPattern("order-block", `${S}/what-are-order-blocks-forex/`), true);
  assert.equal(validPattern("/*"), false);
  assert.equal(validPattern("/courses/*"), true);
});

test("files are recognised from the address", () => {
  assert.equal(isFile(`${S}/wp-content/uploads/2022/07/Order-Block.pdf`), true);
  assert.equal(isFile(`${S}/order-block/`), false);
});

test("trend needs a real change: 10% and at least 5 clicks", () => {
  assert.equal(trendOf(110, 100), "growing");
  assert.equal(trendOf(104, 100), "steady");
  assert.equal(trendOf(8, 4), "steady", "4 more clicks is noise");
  assert.equal(trendOf(80, 100), "decaying");
  assert.equal(trendOf(12, 0), "new");
  assert.equal(trendOf(80, 100, false), "steady", "nothing to compare yet");
});

test("pages group by owner rules, homepage, files, folders, topics and the rest", () => {
  const pages = [
    item(`${S}/`, 200, 90),
    item(`${S}/wp-content/uploads/a.pdf`, 300),
    item(`${S}/wp-content/uploads/b.pdf`, 100),
    item(`${S}/courses/smc/`, 50),
    item(`${S}/courses/ict/`, 40),
    item(`${S}/courses/basics/`, 30),
    item(`${S}/what-are-order-blocks-forex/`, 60, 100),
    item(`${S}/order-block-trading-strategy/`, 30, 40),
    item(`${S}/breaker-vs-order-block/`, 20, 30),
    item(`${S}/prop-firm-trading-guide/`, 70, 20),
    item(`${S}/lot-size-calculator/`, 80),
  ];
  const groups = groupPages(pages, [{ name: "Tools", patterns: ["calculator"] }], true);
  const by = Object.fromEntries(groups.map((g) => [g.name, g]));
  assert.equal(by["Tools"]!.count, 1);
  assert.equal(by["Homepage"]!.trend, "growing");
  assert.equal(by["Files (PDF and documents)"]!.now.clicks, 400);
  assert.equal(by["Courses"]!.kind, "folder");
  assert.equal(by["Courses"]!.count, 3);
  const ob = groups.find((g) => g.kind === "topic")!;
  assert.equal(ob.name, "Order block");
  assert.equal(ob.count, 3);
  assert.equal(ob.trend, "decaying");
  assert.equal(ob.lead, `${S}/what-are-order-blocks-forex/`, "the page that lost most leads");
  assert.equal(by["Other pages"]!.count, 1);
  assert.equal(
    groups.reduce((n, g) => n + g.count, 0),
    pages.length,
    "every page is in exactly one group",
  );
});

test("analytics visits and key events add up per group, and only where known", () => {
  const groups = groupPages(
    [
      item(`${S}/a-one/`, 10, 10, { sessions: 20, prevSessions: 10, keyEvents: 3 }),
      item(`${S}/a-two/`, 10, 10, { sessions: 5, prevSessions: 5, keyEvents: 1 }),
    ],
    [{ name: "A", patterns: ["/a-*"] }],
    true,
  );
  assert.equal(groups[0]!.sessions, 25);
  assert.equal(groups[0]!.keyEvents, 4);
  const none = groupPages([item(`${S}/x.pdf`, 5)], [], true);
  assert.equal(none[0]!.sessions, null, "no Analytics data is not zero visits");
});

test("searches: the brand first, then shared topics; general words do not swallow everything", () => {
  const q = [
    "ghost traders",
    "ghost trading",
    "ghost prop firm",
    "order block pdf",
    "order block trading strategy",
    "what is an order block",
    "fair value gap pdf",
    "fair value gap trading",
    "fair value gap meaning",
    "forex time zone converter",
  ].map((k, i) => item(k, 20 - i));
  const groups = groupQueries(q, ["ghost"], true);
  assert.equal(groups[0]!.name, "Your brand");
  assert.equal(groups[0]!.count, 3);
  const names = groups.map((g) => g.name);
  assert.ok(names.includes("Order block"));
  assert.ok(names.includes("Fair value gap"));
  assert.ok(!names.includes("Pdf"));
});

test("a phrase in more than half the items is too general to be a topic", () => {
  const items = ["forex a", "forex b", "forex c", "forex d", "forex e", "other"].map(
    (text, index) => ({
      index,
      text,
      weight: 1,
    }),
  );
  assert.deepEqual(groupByPhrases(items), []);
});

test("a site with nearly every page under one folder is grouped by topic inside it", () => {
  const slugs = [
    ...[
      "what-is-an-order-block",
      "order-block-strategy",
      "order-block-vs-breaker",
      "order-block-pdf-guide",
    ],
    ...["fair-value-gap-explained", "fair-value-gap-strategy", "fair-value-gap-examples"],
  ];
  const filler = Array.from(
    { length: 18 },
    (_, i) => `note-${i}-${["alpha", "beta", "gamma"][i % 3]}${i}`,
  );
  const pages = [...slugs, ...filler].map((s, i) => item(`${S}/blog/${s}/`, 30 - i));
  const groups = groupPages(pages, [], true);
  const names = groups.map((g) => g.name);
  assert.ok(!names.includes("Blog"));
  assert.ok(names.includes("Order block"));
  assert.ok(names.includes("Fair value gap"));
});

// ---------- content decay ----------

test("the last 16 full months, oldest first, ending last month", () => {
  const m = lastMonths("2026-12-08");
  assert.equal(m.length, 16);
  assert.equal(m[0], "2025-08");
  assert.equal(m.at(-1), "2026-11");
});

test("a page that lost 40% of its best three months is decaying; a small or recent dip is not", () => {
  const months = lastMonths("2026-12-08", 8);
  const cells = (page: string, values: number[]) =>
    values.map((clicks, i) => ({ page, month: months[i]!, clicks }));
  const m = decayMatrix(
    [
      ...cells("https://x.com/fading/", [100, 120, 110, 90, 70, 50, 40, 30]),
      ...cells("https://x.com/steady/", [50, 50, 50, 50, 50, 50, 50, 50]),
      ...cells("https://x.com/tiny/", [6, 9, 6, 3, 1, 1, 0, 0]),
      ...cells("https://x.com/rising/", [0, 0, 10, 20, 40, 60, 80, 90]),
    ],
    months,
  );
  const by = Object.fromEntries(m.rows.map((r) => [r.page.split("/")[3], r]));
  assert.equal(by["fading"]!.decaying, true);
  assert.equal(by["fading"]!.bestAvg, 110);
  assert.equal(by["fading"]!.bestEnded, months[2]);
  assert.equal(by["fading"]!.recentAvg, 40);
  assert.equal(by["steady"]!.decaying, false);
  assert.equal(by["tiny"]!.decaying, false, "under 20 clicks a month at best is too small to call");
  assert.equal(by["rising"]!.decaying, false);
  assert.equal(by["rising"]!.drop, 0);
  assert.equal(m.rows[0]!.page, "https://x.com/fading/", "most clicks first");
});
