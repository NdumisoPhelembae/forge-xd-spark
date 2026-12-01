import { test } from "node:test";
import assert from "node:assert/strict";
import { gapExplained, classifyGap } from "./matrix";

const domains = ["litefinance.org", "fluxcharts.com", "trendspider.com"];

test("Dominated names the competitor that dominates", () => {
  const row = { you: 12, competitors: [16, 1, null] };
  const gap = classifyGap(row.you, row.competitors);
  assert.equal(gap, "Dominated");
  const e = gapExplained({ ...row, gap }, domains)!;
  assert.equal(e.badge, "Dominated by B");
  assert.match(e.detail, /^fluxcharts\.com dominates at position 1; you are at 12\./);
});

test("Untapped with your page ranking says to strengthen it", () => {
  const row = { you: 12, competitors: [null, null, null] };
  const e = gapExplained({ ...row, gap: classifyGap(row.you, row.competitors) }, domains)!;
  assert.equal(e.badge, "Untapped");
  assert.match(e.detail, /Your page is at 12/);
});

test("Defend says you lead", () => {
  const row = { you: 2, competitors: [8, null, null] };
  const e = gapExplained({ ...row, gap: classifyGap(row.you, row.competitors) }, domains)!;
  assert.equal(e.badge, "You lead: defend");
});
