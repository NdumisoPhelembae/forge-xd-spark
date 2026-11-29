import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calendarRows,
  cleanCalendarInput,
  cleanLogInput,
  duplicateKeywords,
  findCovered,
  gapScore,
  shortlist,
  sitemapLocs,
  type CalendarItem,
  type LogEntry,
} from "./gaps";

const entry = (id: number, type: LogEntry["type"], v: number | null, p = v, c = v): LogEntry => ({
  id,
  loggedOn: `2026-11-${10 + id}`,
  platform: "Reddit",
  source: "",
  topic: `topic ${id}`,
  type,
  angle: "",
  volume: v,
  pain: p,
  coverage: c,
  coveredBy: [],
  calendarId: null,
});

describe("gap tracker", () => {
  it("scores gaps out of 15 and shortlists 10 and above, highest first", () => {
    assert.equal(gapScore(entry(1, "Gap", 4, 3, 3)), 10);
    assert.equal(gapScore(entry(1, "Gap", 4, null, 3)), null);
    const list = shortlist([
      entry(1, "Gap", 3, 3, 3),
      entry(2, "Gap", 4, 3, 3),
      entry(3, "Gap", 5),
      entry(4, "Audience question", 5),
    ]);
    assert.deepEqual(
      list.map((e) => e.id),
      [3, 2],
    );
  });

  it("finds pages and searches that already cover a topic", () => {
    const pages = [
      "https://ghosttraders.co/forex-trading-tax-south-africa/",
      "https://ghosttraders.co/what-is-a-prop-firm/",
      "https://ghosttraders.co/about/",
    ];
    assert.deepEqual(findCovered("Forex trading tax in South Africa", pages), [pages[0]]);
    assert.deepEqual(findCovered("Prop firm", pages), [pages[1]]);
    assert.deepEqual(findCovered("How much money to start forex trading", pages), []);
    const q = findCovered(
      "prop firm south africa",
      [],
      [{ query: "prop firms south africa", position: 3.2 }],
    );
    assert.equal(q.length, 1, "a plural still counts as covered");
    const q2 = findCovered(
      "best prop firm south africa",
      [],
      [{ query: "prop firm south africa", position: 3.2 }],
    );
    assert.match(q2[0]!, /position 3\.2/);
  });

  it("reads sitemaps and sitemap indexes", () => {
    assert.deepEqual(
      sitemapLocs(
        `<urlset><url><loc>https://a.com/x?a=1&amp;b=2</loc></url><url><loc><![CDATA[https://a.com/y]]></loc></url></urlset>`,
      ),
      { pages: ["https://a.com/x?a=1&b=2", "https://a.com/y"], sitemaps: [] },
    );
    assert.deepEqual(
      sitemapLocs(
        `<sitemapindex><sitemap><loc>https://a.com/post-sitemap.xml</loc></sitemap></sitemapindex>`,
      ),
      {
        pages: [],
        sitemaps: ["https://a.com/post-sitemap.xml"],
      },
    );
  });

  it("cleans untrusted log and calendar input", () => {
    const log = cleanLogInput(
      {
        topic: "  Is forex   legal ",
        type: "Gap",
        volume: "4",
        pain: 9,
        coverage: 2,
        loggedOn: "bad",
      },
      "2026-11-30",
    );
    assert.deepEqual(log, {
      loggedOn: "2026-11-30",
      platform: "",
      source: "",
      topic: "Is forex legal",
      type: "Gap",
      angle: "",
      volume: 4,
      pain: null,
      coverage: 2,
    });
    assert.equal(
      cleanLogInput({ topic: "x", type: "Brand", volume: 5 }, "2026-11-30")?.volume,
      null,
    );
    assert.equal(cleanLogInput({ topic: " " }, "2026-11-30"), null);
    const cal = cleanCalendarInput({
      headline: "H",
      status: "Done",
      gapScore: 20,
      url: "javascript:alert(1)",
      focusKeyword: "Forex TAX",
    });
    assert.equal(cal?.status, "Idea");
    assert.equal(cal?.gapScore, null);
    assert.equal(cal?.url, "");
    assert.equal(cal?.focusKeyword, "forex tax");
  });

  it("flags a focus keyword used twice and exports the calendar columns", () => {
    const item = (id: number, k: string) =>
      ({
        ...cleanCalendarInput({
          headline: `H${id}`,
          focusKeyword: k,
          sprint: "Sprint 1",
          publishOn: "2026-12-07",
        })!,
        id,
      }) as CalendarItem;
    assert.deepEqual([...duplicateKeywords([item(1, "a"), item(2, "A "), item(3, "b")])], ["a"]);
    assert.deepEqual(calendarRows([item(1, "a")])[0]!.slice(9, 11), [
      "Sprint 1 · 2026-12-07",
      "Idea",
    ]);
  });
});
