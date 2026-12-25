// The date of each site's last Google check, for the admin page only, never the
// customer portal (Ndumiso, 25 December 2026). Client safe.
export type LastCheck = {
  /** The newest check, or null when none was ever saved. */
  at: string | null;
  /** Keywords checked in the last 8 days (checks run weekly), out of `of`. */
  recent: number;
  of: number;
};

export type SiteChecks = {
  siteId: number;
  url: string;
  /** Null when the site has no keywords there to check. */
  gap: LastCheck | null;
  competitors: LastCheck | null;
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
