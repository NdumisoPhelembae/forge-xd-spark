import { test } from "node:test";
import assert from "node:assert/strict";
import {
  brandRegex,
  brandSearch,
  effectOf,
  forecast,
  goalProblem,
  goalStatus,
  toMonths,
  toWeeks,
  weekOf,
  type DayRow,
  type Period,
} from "./progress";

const days = (start: string, n: number, clicks = 10): DayRow[] =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date(`${start}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return { date: d.toISOString().slice(0, 10), clicks, impressions: clicks * 10 };
  });

test("weeks start on Monday and partial weeks are dropped", () => {
  assert.equal(weekOf("2026-12-02"), "2026-11-30"); // a Wednesday
  assert.equal(weekOf("2026-11-30"), "2026-11-30");
  assert.equal(weekOf("2026-12-06"), "2026-11-30"); // Sunday
  // Wednesday 2 Dec for 20 days: the first part week and the last part week go.
  const weeks = toWeeks(days("2026-12-02", 20));
  assert.deepEqual(
    weeks.map((w) => [w.start, w.clicks]),
    [
      ["2026-12-07", 70],
      ["2026-12-14", 70],
    ],
  );
});

test("months keep their day counts", () => {
  const months = toMonths(days("2026-10-30", 5));
  assert.deepEqual(
    months.map((m) => [m.start, m.days]),
    [
      ["2026-10-01", 2],
      ["2026-11-01", 3],
    ],
  );
});

test("brand regex escapes terms for Search Console", () => {
  assert.equal(brandRegex(["ghost traders", "gt.co"]), "(?i)(ghost traders|gt\\.co)");
  assert.equal(brandRegex([" "]), null);
});

test("brand search compares the last 28 days with the 28 before", () => {
  const b = brandSearch({
    terms: ["ghosttraders"],
    days: days("2026-11-01", 30, 3),
    queriesNow: [
      { key: "ghosttraders login", clicks: 40, impressions: 100 },
      { key: "ghosttraders", clicks: 60, impressions: 90 },
      { key: "forex course", clicks: 100, impressions: 900 },
    ],
    queriesBefore: [{ key: "ghosttraders", clicks: 50, impressions: 80 }],
    totalClicksNow: 400,
  });
  assert.deepEqual(b.now, { clicks: 100, impressions: 190 });
  assert.deepEqual(b.before, { clicks: 50, impressions: 80 });
  assert.equal(b.share, 0.25);
  assert.deepEqual(
    b.top.map((t) => [t.query, t.clicksBefore]),
    [
      ["ghosttraders", 50],
      ["ghosttraders login", 0],
    ],
  );
});

const weeksOf = (values: number[]): Period[] =>
  values.map((clicks, i) => {
    const d = new Date("2026-06-01T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + i * 7);
    return { start: d.toISOString().slice(0, 10), clicks, impressions: clicks * 10 };
  });

test("an event's effect compares 4 weeks before with the 4 after", () => {
  const weeks = weeksOf([10, 10, 10, 10, 99, 20, 20, 20, 20]);
  assert.deepEqual(effectOf(weeks[4]!.start, weeks), { before: 40, after: 80, change: 1 });
  assert.equal(effectOf(weeks[6]!.start, weeks), null, "not 4 weeks after yet");
});

test("forecast follows the trend of the last 12 weeks", () => {
  // 100 a week growing by 10: week 11 is 210, so 4 weeks ahead the weeks are 220..250.
  const weeks = weeksOf(Array.from({ length: 12 }, (_, i) => 100 + i * 10));
  const last = weeks[11]!.start;
  const target = new Date(`${last}T00:00:00Z`);
  target.setUTCDate(target.getUTCDate() + 28);
  const f = forecast(weeks, "clicks", target.toISOString().slice(0, 10));
  assert.deepEqual(f, { projected: 220 + 230 + 240 + 250, perWeek: 10 });
  assert.equal(forecast(weeks.slice(0, 5), "clicks", "2027-01-01"), null);
});

test("goal status: on track, behind, reached and missed", () => {
  const weeks = weeksOf(Array.from({ length: 12 }, (_, i) => 100 + i * 10));
  const goal = {
    metric: "clicks" as const,
    baseline: 600,
    target: 900,
    targetDate: "2026-10-26",
    setOn: "2026-08-01",
  };
  assert.equal(goalStatus(goal, 750, weeks, "2026-08-24").state, "on_track");
  assert.equal(goalStatus({ ...goal, target: 5000 }, 750, weeks, "2026-08-24").state, "behind");
  assert.equal(goalStatus(goal, 950, weeks, "2026-08-24").state, "reached");
  assert.equal(goalStatus(goal, 750, weeks, "2026-11-01").state, "missed");
  assert.equal(goalStatus(goal, 750, weeks, "2026-08-24").progress, 0.5);
});

test("goal input is checked", () => {
  const ok = {
    metric: "clicks",
    target: 1200,
    targetDate: "2027-06-30",
    baseline: 1000,
    today: "2026-12-03",
  };
  assert.equal(goalProblem(ok), null);
  assert.match(goalProblem({ ...ok, target: 900 }) ?? "", /above your last 28 days/);
  assert.match(goalProblem({ ...ok, targetDate: "2026-12-10" }) ?? "", /four weeks away/);
  assert.match(goalProblem({ ...ok, metric: "leads" }) ?? "", /clicks or impressions/);
});
