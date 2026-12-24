// The admin's Visibility Gap method check (24 December 2026). Pure part.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { summarise } from "./method-check.server";

const test = (over: Partial<Parameters<typeof summarise>[0][number]> = {}) => ({
  baseline_ctr: 0.05,
  baseline_position: 2.2, // market 15%
  after_ctr: 0.1,
  after_impressions: 1000,
  market_ctr: null,
  site_ctr: 0.08,
  ...over,
});

describe("method check", () => {
  it("compares what each lens said was missing with what the rewrite gained", () => {
    const m = summarise(Array.from({ length: 5 }, () => test()));
    // Market: (15% - 5%) x 1,000 = 100 a test; gained (10% - 5%) x 1,000 = 50.
    assert.deepEqual(m.market, {
      tests: 5,
      predicted: 500,
      gained: 250,
      medianError: 50,
      overstated: 5,
    });
    // Site: (8% - 5%) x 1,000 = 30 a test, under the 50 gained.
    assert.deepEqual(m.site, {
      tests: 5,
      predicted: 150,
      gained: 250,
      medianError: 20,
      overstated: 0,
    });
  });

  it("waits for 5 tests, and counts old tests for the market lens only", () => {
    const m = summarise([...Array.from({ length: 4 }, () => test()), test({ site_ctr: null })]);
    assert.equal(m.market?.tests, 5);
    assert.equal(m.site, null);
    assert.equal(summarise([test()]).market, null);
  });
});
