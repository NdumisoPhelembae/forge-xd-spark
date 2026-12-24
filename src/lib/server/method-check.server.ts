// Method check for the admin (Ndumiso, 24 December 2026): how close each
// Visibility Gap lens came to what CTR test rewrites actually gained. For every
// measured test on a keyword in positions 1 to 5, the clicks each lens said were
// missing (at the after period's impressions) are set against the clicks the
// rewrite gained. Totals only, across all accounts, and only once 5 tests count,
// because single tests are users' own Search Console data. Server only.
import { rows } from "./db.server";
import { expectedCtr } from "../visibility-gap";

/** Tests needed before a lens's result is shown. */
export const MIN_TESTS = 5;

export type LensCheck = {
  tests: number;
  /** Clicks the lens said were missing, summed. */
  predicted: number;
  /** Clicks the rewrites gained, summed (can be negative). */
  gained: number;
  /** Middle of the per test gaps between prediction and result, in clicks. */
  medianError: number;
  /** Tests where the lens expected more than the rewrite gained. */
  overstated: number;
};

export type MethodCheck = {
  measured: number;
  market: LensCheck | null;
  site: LensCheck | null;
};

type Test = {
  baseline_ctr: number;
  baseline_position: number;
  after_ctr: number;
  after_impressions: number;
  market_ctr: number | null;
  site_ctr: number | null;
};

function median(list: number[]): number {
  const s = [...list].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function summarise(tests: Test[]): MethodCheck {
  const lens = (pick: (t: Test) => number | null): LensCheck | null => {
    const list = tests
      .map((t) => ({ t, expected: pick(t) }))
      .filter((x): x is { t: Test; expected: number } => x.expected !== null);
    if (list.length < MIN_TESTS) return null;
    const pairs = list.map(({ t, expected }) => ({
      predicted: Math.max(0, expected - t.baseline_ctr) * t.after_impressions,
      gained: (t.after_ctr - t.baseline_ctr) * t.after_impressions,
    }));
    return {
      tests: pairs.length,
      predicted: Math.round(pairs.reduce((s, p) => s + p.predicted, 0)),
      gained: Math.round(pairs.reduce((s, p) => s + p.gained, 0)),
      medianError: Math.round(median(pairs.map((p) => Math.abs(p.predicted - p.gained)))),
      overstated: pairs.filter((p) => p.predicted > p.gained).length,
    };
  };
  return {
    measured: tests.length,
    market: lens((t) => t.market_ctr ?? expectedCtr(t.baseline_position)),
    site: lens((t) => t.site_ctr),
  };
}

export async function methodCheck(): Promise<MethodCheck> {
  const list = await rows<Test>(
    `SELECT baseline_ctr, baseline_position, after_ctr, after_impressions, market_ctr, site_ctr
       FROM ctr_tests
      WHERE measured_at IS NOT NULL AND after_impressions > 0 AND after_ctr IS NOT NULL
        AND baseline_ctr IS NOT NULL AND baseline_position IS NOT NULL
        AND baseline_position > 0 AND baseline_position <= 5`,
  );
  return summarise(
    list.map((t) => ({
      baseline_ctr: Number(t.baseline_ctr),
      baseline_position: Number(t.baseline_position),
      after_ctr: Number(t.after_ctr),
      after_impressions: Number(t.after_impressions),
      market_ctr: t.market_ctr === null ? null : Number(t.market_ctr),
      site_ctr: t.site_ctr === null ? null : Number(t.site_ctr),
    })),
  );
}
