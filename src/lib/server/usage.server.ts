// Usage meters for plan limits. Counted on the server so clearing the
// browser or switching device never resets them. Server only.
import { sha256 } from "./crypto.server";
import { exec, first } from "./db.server";

export type Metric =
  | "geo_check"
  | "competitor_keyword"
  | "crawl"
  | "live_pull"
  | "ctr_test"
  | "citation"
  | "brief"
  | "report_email"
  | "cannibal_serp";

/** Calendar month in UTC, e.g. "2026-11". */
export function currentPeriod(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

export async function usageFor(userId: number, metric: Metric, period = currentPeriod()) {
  const row = await first<{ used: number }>(
    "SELECT used FROM usage_counters WHERE user_id = ? AND metric = ? AND period = ?",
    [userId, metric, period],
  );
  return Number(row?.used ?? 0);
}

/**
 * Uses one unit if the limit allows it. Atomic: two requests at the same
 * moment can never both take the last unit. Returns whether it was allowed.
 */
export async function consume(
  userId: number,
  metric: Metric,
  limit: number,
  period = currentPeriod(),
): Promise<{ allowed: boolean; used: number; limit: number }> {
  if (limit === Number.POSITIVE_INFINITY) {
    await exec(
      `INSERT INTO usage_counters (user_id, metric, period, used) VALUES (?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE used = used + 1`,
      [userId, metric, period],
    );
    return { allowed: true, used: await usageFor(userId, metric, period), limit };
  }
  await exec(
    "INSERT IGNORE INTO usage_counters (user_id, metric, period, used) VALUES (?, ?, ?, 0)",
    [userId, metric, period],
  );
  const result = await exec(
    `UPDATE usage_counters SET used = used + 1
     WHERE user_id = ? AND metric = ? AND period = ? AND used < ?`,
    [userId, metric, period, limit],
  );
  return {
    allowed: result.affectedRows === 1,
    used: await usageFor(userId, metric, period),
    limit,
  };
}

/** Gives a unit back, for example when the work it paid for failed. */
export async function refund(userId: number, metric: Metric, period = currentPeriod()) {
  await exec(
    "UPDATE usage_counters SET used = used - 1 WHERE user_id = ? AND metric = ? AND period = ? AND used > 0",
    [userId, metric, period],
  );
}

/**
 * A second meter keyed on a scrambled IP address plus a device signature, so
 * opening extra free accounts on the same device does not reset free limits.
 * Only the hash is stored, and rows are deleted after 30 days.
 */
export function deviceFingerprint(ip: string, userAgent: string, acceptLanguage = ""): string {
  const salt = process.env["APP_ENCRYPTION_KEY"] ?? "forgexd";
  return sha256(`${salt}|${ip}|${userAgent}|${acceptLanguage}`);
}

export async function consumeForDevice(
  fingerprint: string,
  metric: Metric,
  limit: number,
  period = currentPeriod(),
): Promise<boolean> {
  await exec(
    "INSERT IGNORE INTO usage_fingerprints (metric, period, fingerprint, used) VALUES (?, ?, ?, 0)",
    [metric, period, fingerprint],
  );
  const result = await exec(
    `UPDATE usage_fingerprints SET used = used + 1
     WHERE metric = ? AND period = ? AND fingerprint = ? AND used < ?`,
    [metric, period, fingerprint, limit],
  );
  return result.affectedRows === 1;
}

export async function deleteOldFingerprints(): Promise<number> {
  return (
    await exec(
      "DELETE FROM usage_fingerprints WHERE created_at < UTC_TIMESTAMP() - INTERVAL 30 DAY",
    )
  ).affectedRows;
}

export async function refundDevice(fingerprint: string, metric: Metric, period = currentPeriod()) {
  await exec(
    "UPDATE usage_fingerprints SET used = used - 1 WHERE metric = ? AND period = ? AND fingerprint = ? AND used > 0",
    [metric, period, fingerprint],
  );
}
