import { test } from "node:test";
import assert from "node:assert/strict";
import { buildChannelReport, channelOf, fullMonths, money, shares } from "./channels";

test("visits sort into channels: AI by source first, search by engine", () => {
  assert.equal(channelOf("Referral", "chatgpt.com"), "ai");
  assert.equal(channelOf("Organic Search", "google"), "google");
  assert.equal(channelOf("Organic Search", "bing"), "bing");
  assert.equal(channelOf("Organic Search", "duckduckgo"), "other_search");
  assert.equal(channelOf("Paid Search", "google"), "paid");
  assert.equal(channelOf("Cross-network", "google"), "paid");
  assert.equal(channelOf("Direct", "(direct)"), "direct");
  assert.equal(channelOf("Organic Social", "facebook.com"), "social");
  assert.equal(channelOf("Paid Social", "facebook.com"), "paid");
  assert.equal(channelOf("Email", "newsletter"), "email");
  assert.equal(channelOf("Unassigned", "x"), "other");
});

test("the last full months, oldest first", () => {
  assert.deepEqual(fullMonths("2026-12-09", 3), ["2026-09", "2026-10", "2026-11"]);
});

const months = ["2026-09", "2026-10", "2026-11"];
const row = (
  month: string,
  group: string,
  source: string,
  sessions: number,
  leads: number,
  revenue = 0,
) => ({
  month,
  group,
  source,
  sessions,
  leads,
  revenue,
});
const report = buildChannelReport(
  [
    ...months.map((m) => row(m, "Organic Search", "google", 1000, 30)),
    ...months.map((m) => row(m, "Organic Search", "bing", 100, 3)),
    ...months.map((m) => row(m, "Paid Search", "google", 300, 6)),
    ...months.map((m) => row(m, "Referral", "chatgpt.com", 50, 3)),
    row("2026-08", "Direct", "(direct)", 999, 99),
  ],
  months,
  { "2026-09": 900, "2026-10": 900, "2026-11": 900 },
);

test("channels add up by month, and rows outside the months are left out", () => {
  const google = report.byChannel.find((c) => c.key === "google")!;
  assert.equal(google.total.leads, 90);
  assert.equal(
    report.byChannel.some((c) => c.key === "direct"),
    false,
  );
  assert.deepEqual(report.adCost, [900, 900, 900]);
});

test("shares of leads, largest first", () => {
  const s = shares(report, "leads");
  assert.deepEqual(
    s.map((x) => x.key),
    ["google", "paid", "bing", "ai"],
  );
  assert.equal(Math.round(s[0]!.share * 100), 71);
  assert.deepEqual(shares(report, "revenue"), [], "no revenue tracked");
});

test("search against ads in money", () => {
  const m = money(report, { seoSpend: 1000, leadValue: 50, adEquivalent: 2400 });
  assert.equal(m.searchLeads, 33);
  assert.equal(m.paidLeads, 6);
  assert.equal(Math.round(m.searchCostPerLead!), 30);
  assert.equal(m.paidCostPerLead, 150);
  assert.equal(m.searchValue, 1650);
  const none = money(report, { seoSpend: null, leadValue: null, adEquivalent: null });
  assert.equal(none.searchCostPerLead, null);
  assert.equal(none.searchValue, null);
});

test("the monthly email line: search's share of last month's leads, and AI when there is any", async () => {
  const { lastMonthLine } = await import("./channels");
  assert.equal(
    lastMonthLine(report),
    "In November, search brought 79% of your leads (33 of 42), and AI assistants 3.",
  );
  assert.equal(lastMonthLine(buildChannelReport([], months)), null);
});
