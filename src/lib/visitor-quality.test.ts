import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { judgeQuality, qualitySentence } from "./visitor-quality";

const v = (sessions: number, engaged: number, keyEvents: number) => ({
  sessions,
  engaged,
  keyEvents,
});

describe("visitor quality", () => {
  it("needs enough visits in both windows", () => {
    const q = judgeQuality(v(10, 5, 0), v(100, 60, 2));
    assert.equal(q.verdict, "few_visits");
    assert.match(qualitySentence(q), /Too few visits/);
  });

  it("calls a 5 point engagement rise better", () => {
    const q = judgeQuality(v(100, 50, 0), v(100, 56, 0));
    assert.equal(q.verdict, "better");
    assert.ok(Math.abs((q.engagementChange ?? 0) - 0.06) < 1e-9);
    assert.equal(q.leadRateChange, null);
  });

  it("calls falling key events per visit worse", () => {
    const q = judgeQuality(v(100, 50, 10), v(200, 100, 10));
    assert.equal(q.verdict, "worse");
    assert.equal(q.leadRateChange, -0.5);
  });

  it("calls mixed or small moves the same", () => {
    assert.equal(judgeQuality(v(100, 50, 0), v(120, 61, 0)).verdict, "same");
    assert.equal(judgeQuality(v(100, 50, 10), v(100, 40, 20)).verdict, "same");
  });

  it("writes one plain sentence", () => {
    const sentence = qualitySentence(judgeQuality(v(100, 50, 4), v(140, 84, 9)));
    assert.equal(
      sentence,
      "Visits from Google search 100 → 140, engaged 50% → 60%, key events 4 → 9. The new copy brings better visitors.",
    );
  });
});
