import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  costOf,
  creditsFor,
  FEATURE_CEILING,
  FEATURE_ESTIMATE,
  MONTHLY_CREDITS,
  TOPUP,
} from "./ai-credits";

describe("AI credits: rules", () => {
  it("includes about 1.5% of each plan's price and none on Free", () => {
    assert.deepEqual(MONTHLY_CREDITS, {
      free: 0,
      starter: 150,
      pro: 400,
      agency: 1500,
      enterprise: 1500,
    });
    // 1 credit is $0.002 of AI: Starter 150 is $0.30 of $19, Pro 400 is $0.80 of $59.
    assert.ok((MONTHLY_CREDITS.pro * 0.002) / 59 < 0.02);
  });
  it("keeps the top-up's AI cost at 20% of its price", () => {
    assert.equal((TOPUP.credits * 0.002) / TOPUP.usd, 0.2);
  });
  it("rounds credits up, at least 1", () => {
    assert.equal(creditsFor(0), 1);
    assert.equal(creditsFor(0.002), 1);
    assert.equal(creditsFor(0.0021), 2);
    assert.equal(creditsFor(0.01), 5);
  });
  it("prices tokens per model, with cache and batch discounts", () => {
    // 2,000 tokens in and 400 out on Sonnet 5.5: $0.004 + $0.004.
    assert.equal(
      costOf("claude-sonnet-5-5", { input: 2000, output: 400, cacheWrite: 0, cacheRead: 0 }),
      0.008,
    );
    assert.equal(
      costOf("claude-haiku-5-5", { input: 10000, output: 1000, cacheWrite: 0, cacheRead: 0 }, true),
      0.00075,
    );
  });
  it("never estimates above a feature's ceiling", () => {
    for (const k of Object.keys(FEATURE_ESTIMATE) as Array<keyof typeof FEATURE_ESTIMATE>)
      assert.ok(FEATURE_ESTIMATE[k] <= FEATURE_CEILING[k]);
  });
});
