// Service wide daily counters for Google APIs with a fixed daily quota.
// PageSpeed Insights allows 25,000 requests a day per Google Cloud project and
// resets at midnight Pacific time, so the day here is the Pacific date. We stop
// below the quota to leave headroom; work that does not fit waits for the
// next day. Server only.
import { exec, first } from "./db.server";

export type QuotaApi = "pagespeed";

const DEFAULT_CAPS: Record<QuotaApi, number> = { pagespeed: 23_000 };

/** The daily cap, overridable with PAGESPEED_DAILY_LIMIT in the environment. */
export function dailyCap(api: QuotaApi): number {
  const raw = Number(process.env["PAGESPEED_DAILY_LIMIT"]);
  return api === "pagespeed" && Number.isFinite(raw) && raw >= 0
    ? Math.floor(raw)
    : DEFAULT_CAPS[api];
}

/** The quota day, e.g. "2026-11-30", in Pacific time. */
export function quotaDay(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export async function usedToday(api: QuotaApi, now = new Date()): Promise<number> {
  const row = await first<{ used: number }>(
    "SELECT used FROM api_daily_usage WHERE api = ? AND day = ?",
    [api, quotaDay(now)],
  );
  return Number(row?.used ?? 0);
}

/**
 * Takes one call from today's allowance. Atomic, so parallel crawls can never
 * go past the cap together. Returns false when today's allowance is used up.
 */
export async function takeCall(api: QuotaApi, now = new Date()): Promise<boolean> {
  const day = quotaDay(now);
  await exec("INSERT IGNORE INTO api_daily_usage (api, day, used) VALUES (?, ?, 0)", [api, day]);
  const result = await exec(
    "UPDATE api_daily_usage SET used = used + 1 WHERE api = ? AND day = ? AND used < ?",
    [api, day, dailyCap(api)],
  );
  if (result.affectedRows !== 1) {
    const { alert } = await import("./mail.server");
    await alert(
      `pagespeed_cap_${day}`,
      "PageSpeed daily allowance reached",
      `The ${dailyCap(api)} lab tests for ${day} (Pacific) are used. Remaining speed checks wait for tomorrow.`,
    );
    return false;
  }
  return true;
}

/** Old days are only kept for a month, to see usage over time. */
export async function pruneQuotaDays(): Promise<void> {
  await exec("DELETE FROM api_daily_usage WHERE day < ?", [
    quotaDay(new Date(Date.now() - 31 * 86_400_000)),
  ]);
}
