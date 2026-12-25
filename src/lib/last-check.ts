// The date of the last Google check, shown on the Visibility Gap and Competitors
// to ForgeXD admins only (Ndumiso, 25 December 2026). Client safe.
export type LastCheck = {
  /** The newest check, or null when none was ever saved. */
  at: string | null;
  /** Keywords checked in the last 8 days (checks run weekly), out of `of`. */
  recent: number;
  of: number;
};

/** The last check across tracked keywords, from each one's own check date (yyyy-mm-dd). */
export function lastCheckOf(dates: Array<string | null>, now = new Date()): LastCheck {
  const known = dates.filter((d): d is string => Boolean(d)).sort();
  const since = new Date(now.getTime() - 8 * 86_400_000).toISOString().slice(0, 10);
  return {
    at: known.at(-1) ?? null,
    recent: known.filter((d) => d >= since).length,
    of: dates.length,
  };
}
