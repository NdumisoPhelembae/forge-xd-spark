// The 28 day CTR verdict (SOP-003), made robust to changes that hit the whole
// site at once. Three ideas:
// 1. A comparison group: the site's untouched keywords at a similar position,
//    over the same two windows. If the whole site's click rate moved, the
//    rewritten keyword is judged against that movement, not against zero.
// 2. A confidence label from the number of impressions behind the change.
// 3. Visibility up: impressions grew a lot while the click rate held. Google
//    may be answering more of the search itself (AI Overviews and the like),
//    so the page is seen more but clicked less, which no title can fix.
// Pure functions, shared by the server and tests.

export type Window = { clicks: number; impressions: number; position: number };
export type QueryRow = { query: string; clicks: number; impressions: number; position: number };

export type Confidence = "clear" | "likely" | "no_change" | "too_little";
export type VerdictStatus = "on_track" | "rewrite" | "visibility_up";

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  clear: "Clear",
  likely: "Likely",
  no_change: "No clear change",
  too_little: "Too little data yet",
};

/** Similar position: within this many places of the rewritten keyword's baseline position. */
export const CONTROL_POSITION_RANGE = 1.5;
/** A comparison group needs at least this many keywords and impressions to count. */
export const CONTROL_MIN_KEYWORDS = 5;
export const CONTROL_MIN_IMPRESSIONS = 500;
/** Each side of a test needs this many impressions before a confidence label means anything. */
export const MIN_IMPRESSIONS = 100;

export type Control = {
  /** Comparison group click rate after, divided by before. 1 means no site wide change. */
  ctrRatio: number;
  /** Comparison group impressions after, divided by before. */
  impressionsRatio: number;
  keywords: number;
};

const ctrOf = (w: { clicks: number; impressions: number }) =>
  w.impressions > 0 ? w.clicks / w.impressions : 0;

/**
 * The comparison group: keywords present in both windows, at a similar
 * position before the change, not being tested themselves.
 */
export function controlGroup(
  before: QueryRow[],
  after: QueryRow[],
  position: number,
  exclude: Iterable<string>,
): Control | null {
  const skip = new Set([...exclude].map((k) => k.trim().toLowerCase()));
  const later = new Map(after.map((r) => [r.query.trim().toLowerCase(), r]));
  const sum = { bc: 0, bi: 0, ac: 0, ai: 0, n: 0 };
  for (const b of before) {
    const key = b.query.trim().toLowerCase();
    if (skip.has(key)) continue;
    if (Math.abs(b.position - position) > CONTROL_POSITION_RANGE) continue;
    const a = later.get(key);
    if (!a || b.impressions < 20 || a.impressions < 20) continue;
    sum.bc += b.clicks;
    sum.bi += b.impressions;
    sum.ac += a.clicks;
    sum.ai += a.impressions;
    sum.n += 1;
  }
  if (sum.n < CONTROL_MIN_KEYWORDS || sum.bi < CONTROL_MIN_IMPRESSIONS || sum.bc === 0) return null;
  return {
    ctrRatio: sum.ac / sum.ai / (sum.bc / sum.bi),
    impressionsRatio: sum.ai / sum.bi,
    keywords: sum.n,
  };
}

/**
 * How sure we can be that the click rate really changed, beyond what the
 * comparison group explains. A two proportion test on clicks over
 * impressions, with the before rate adjusted by the site wide change.
 */
export function confidence(before: Window, after: Window, ctrRatio = 1): Confidence {
  const n1 = before.impressions;
  const n2 = after.impressions;
  if (n1 < MIN_IMPRESSIONS || n2 < MIN_IMPRESSIONS) return "too_little";
  const p1 = Math.min(1, ctrOf(before) * ctrRatio);
  const p2 = ctrOf(after);
  const pooled = (p1 * n1 + p2 * n2) / (n1 + n2);
  const se = Math.sqrt(Math.max(pooled * (1 - pooled), 1e-9) * (1 / n1 + 1 / n2));
  const z = Math.abs(p2 - p1) / se;
  if (z >= 2.58) return "clear";
  if (z >= 1.65) return "likely";
  // Enough data to have seen a 20% change, and none showed up.
  return (0.2 * p1) / se >= 1.96 ? "no_change" : "too_little";
}

export type Verdict = {
  status: VerdictStatus;
  confidence: Confidence;
  /** Click rate change beyond the comparison group: 0.18 means 18% better than similar keywords. */
  lift: number | null;
  /** Impressions after, divided by before, minus one. */
  impressionsChange: number;
  control: Control | null;
};

export function verdict(input: {
  before: Window;
  after: Window;
  /** Expected click rate for the new position (SOP-001), or null beyond position 5. */
  benchmark: number | null;
  control: Control | null;
}): Verdict {
  const { before, after, benchmark, control } = input;
  const ratio = control?.ctrRatio ?? 1;
  const expected = ctrOf(before) * ratio;
  const lift = expected > 0 ? ctrOf(after) / expected - 1 : null;
  const conf = confidence(before, after, ratio);
  const sure = conf === "clear" || conf === "likely";
  const impressionsChange = before.impressions > 0 ? after.impressions / before.impressions - 1 : 0;
  const base = { confidence: conf, lift, impressionsChange, control };

  // Clearly worse than similar keywords: rewrite, even if it still clears the benchmark.
  if (lift !== null && lift <= -0.15 && conf === "clear") return { ...base, status: "rewrite" };
  const benchmarkMet =
    after.impressions > 0 &&
    (benchmark !== null ? ctrOf(after) >= benchmark : ctrOf(after) > ctrOf(before));
  // Beat the comparison group by 10% or more, with confidence: the rewrite worked.
  const beatSimilar = lift !== null && lift >= 0.1 && sure;
  if (benchmarkMet || beatSimilar) return { ...base, status: "on_track" };
  // Seen far more, clicked about the same, position held: keep it, a title cannot win these clicks.
  const siteGrowth = control ? control.impressionsRatio - 1 : 0;
  const visibilityUp =
    impressionsChange >= 0.3 &&
    impressionsChange - siteGrowth >= 0.2 &&
    after.position <= before.position + 0.5 &&
    (lift === null || lift > -0.15);
  if (visibilityUp) return { ...base, status: "visibility_up" };
  return { ...base, status: "rewrite" };
}
