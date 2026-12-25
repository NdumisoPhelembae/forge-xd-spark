import assert from "node:assert/strict";
import { test } from "node:test";
import { lastCheckOf } from "./last-check";

test("the last Google check is the newest one, with how many are from the last week", () => {
  const now = new Date("2026-12-25T10:00:00Z");
  assert.deepEqual(lastCheckOf(["2026-11-30", "2026-11-28", null], now), {
    at: "2026-11-30",
    recent: 0,
    of: 3,
  });
  assert.deepEqual(lastCheckOf(["2026-12-24", "2026-12-17", "2026-12-16"], now), {
    at: "2026-12-24",
    recent: 2,
    of: 3,
  });
  assert.deepEqual(lastCheckOf([null], now), { at: null, recent: 0, of: 1 });
});
